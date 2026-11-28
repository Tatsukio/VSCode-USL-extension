// node dist/fixes-test.js <dir> [show-file-substring]: format + unused-variable removal over all .usl files (nothing is written)
import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
import { formatEdits, unusedVariableEdits, applyEdits } from '../src/core/fixes';
import { parse } from '../src/core/parser';
const [dir, show, mode] = process.argv.slice(2);
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const files = walk(dir);
let changed = 0, skipped = 0, edits = 0; const reasons: Record<string, number> = {};
const out = '/tmp/claude-0/-home-claude/caf3aded-134f-57f9-b273-236a9a819611/scratchpad/fmt';
if (mode !== 'unused') for (const f of files) {
  const t = fs.readFileSync(f, 'latin1');
  const r = formatEdits(t, { indent: '\t', innerSpaces: (process.env.COLLAPSE ? 'collapse' : 'keep'), tabSize: 4 });
  if (r.skipped) { skipped++; reasons[r.skipped] = (reasons[r.skipped] ?? 0) + 1; if (show && f.includes(show)) console.log('SKIP', f, r.skipped); continue; }
  if (r.edits.length) { changed++; edits += r.edits.length; }
  const after = applyEdits(t, r.edits);
  if (show && f.includes(show)) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(out + '/' + path.basename(f), after, 'latin1'); fs.writeFileSync(out + '/' + path.basename(f) + '.orig', t, 'latin1'); }
  // idempotent?
  const r2 = formatEdits(after, { indent: '\t', innerSpaces: (process.env.COLLAPSE ? 'collapse' : 'keep'), tabSize: 4 });
  if (r2.edits.length) console.log('NOT IDEMPOTENT', f, r2.edits.length);
}
if (mode !== 'unused') console.log(`format: ${files.length} files, ${changed} changed (${edits} edits), ${skipped} skipped`, reasons);
if (mode !== 'format') {
  const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
  const prog = new Program(nat.catalog, nat.exe);
  for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
  let removed = 0, kept = 0, filesCh = 0, newErr = 0;
  for (const f of files) {
    let text = fs.readFileSync(f, 'latin1');
    const before = prog.check(f, DEFAULT_OPTIONS).diags.filter(d => d.severity === 'error').length;
    let any = false;
    for (let pass = 0; pass < 5; pass++) {
      const res = prog.check(f, DEFAULT_OPTIONS);
      const u = unusedVariableEdits(text, res.file!.ast.classes, res, undefined, (process.env.CALLS as any) ?? 'keep');
      kept += pass === 0 ? u.kept.length : 0;
      if (pass === 0 && u.kept.length && show) for (const k of u.kept) console.log('KEPT', path.basename(f), k.name, k.reason);
      if (!u.edits.length) break;
      any = true; removed += u.removed.length;
      if (show && f.includes(show)) console.log('pass', pass, u.removed.join(','));
      text = applyEdits(text, u.edits);
      prog.setFile(f, f, text);
    }
    if (any) {
      filesCh++;
      const after = prog.check(f, DEFAULT_OPTIONS).diags.filter(d => d.severity === 'error');
      if (after.length > before) { newErr++; console.log('NEW ERRORS', f, after.slice(0, 3).map(d => d.message)); }
      if (show && f.includes(show)) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(out + '/' + path.basename(f) + '.unused', text, 'latin1'); }
    }
  }
  console.log(`unused: ${removed} variables removed in ${filesCh} files, ${kept} kept, ${newErr} files with new errors`);
}

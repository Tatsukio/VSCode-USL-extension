// node dist/simplify-test.js <dir> [show-file-substring]: Format with simplify over all .usl files (nothing is written)
// checks: no new parse / type errors, the second run changes nothing, and lists samples of each rewrite
import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
import { formatEdits, simplifyEdits, applyEdits } from '../src/core/fixes';
import { parse } from '../src/core/parser';
const [dir, show] = process.argv.slice(2);
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const files = walk(dir);
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
const all = !!process.env.ALL;
const o = { returnParens: true, boolCompares: true, emptyStrings: true, defaultInits: all, constructorDefaults: all, emptyStringsInComments: all, stringFunctions: prog.stringFunctionNames(), emptyConstructors: all, commentCode: all };
const withBase = (f: import('../src/core/analyzer').CheckResult) => ({ ...o, baseInfo: f.file ? prog.baseProcInfo(f.file) : undefined });
const fo = { indent: '\t', innerSpaces: 'keep' as const, tabSize: 4, keywordSpaces: 'around' as const, commaSpaces: all, statementSpaces: all, commentCode: all };
let nEdits = 0, nFiles = 0, newErr = 0, notIdem = 0, skipped = 0; const samples: Record<string, string[]> = {};
const inComment = (t: string, pos: number) => { const ls = t.lastIndexOf('\n', pos); const line = t.slice(ls + 1, pos); return line.includes('//') || t.lastIndexOf('/*', pos) > t.lastIndexOf('*/', pos); };
const kind = (a: string, b: string) => b === '' && /\n/.test(a) ? 'ctor' : b === '' ? 'init' : /^return/.test(a) || /^\s*\(/.test(a) && !/[=!]=/.test(a) ? 'return' : /IsEmpty|Empty\(\)/.test(b) ? 'empty' : 'bool';
const outDir = process.env.SIMP_OUT ?? path.join(require('os').tmpdir(), 'usl-simp');
for (const f of files) {
  const t = fs.readFileSync(f, 'latin1');
  const res = prog.check(f, DEFAULT_OPTIONS);
  const errBefore = res.diags.filter(d => d.severity === 'error').length;
  const s = simplifyEdits(t, res.file!.ast.classes, res, withBase(res));
  let t1 = t;
  if (s.length) {
    t1 = applyEdits(t, s);
    if (parse(t1).errors.length > res.file!.ast.errors.length) { console.log('PARSE WORSE', f); t1 = t; }
    else {
      nFiles++; nEdits += s.length;
      for (const e of s) { const a = t.slice(e.start, e.end); const k = inComment(t, e.start) ? 'comment' : kind(a, e.text); (samples[k] ??= []).push(`${path.basename(f)}: ${a.replace(/\s+/g, ' ')}  ->  ${e.text.replace(/\s+/g, ' ')}`); }
      prog.setFile(f, f, t1);
      const errAfter = prog.check(f, DEFAULT_OPTIONS).diags.filter(d => d.severity === 'error');
      if (errAfter.length > errBefore) { newErr++; console.log('NEW ERRORS', f, errAfter.slice(0, 3).map(d => d.message)); }
    }
  }
  const r = formatEdits(t1, fo);
  if (r.skipped) { skipped++; prog.setFile(f, f, t); continue; }
  const t2 = applyEdits(t1, r.edits);
  prog.setFile(f, f, t2);
  const res2 = prog.check(f, DEFAULT_OPTIONS);
  const s2 = simplifyEdits(t2, res2.file!.ast.classes, res2, withBase(res2));
  const r2 = formatEdits(applyEdits(t2, s2), fo);
  if (s2.length || r2.edits.length) { notIdem++; if (notIdem < 6) console.log('NOT IDEMPOTENT', f, s2.slice(0, 2).map(e => t2.slice(e.start, e.end) + ' -> ' + e.text), r2.edits.length); }
  if (show && f.includes(show)) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(outDir + '/' + path.basename(f), t2, 'latin1'); fs.writeFileSync(outDir + '/' + path.basename(f) + '.orig', t, 'latin1'); }
  prog.setFile(f, f, t);
}
console.log(`simplify: ${files.length} files, ${nFiles} changed, ${nEdits} rewrites, ${newErr} files with new errors, ${notIdem} not idempotent, ${skipped} format skipped`);
for (const [k, v] of Object.entries(samples)) { console.log(`--- ${k}: ${v.length}`); (process.env.SAMPLES_ALL ? v : v.filter((_, i) => i % Math.max(1, Math.floor(v.length / 12)) === 0).slice(0, 14)).forEach(x => console.log('  ' + x)); }

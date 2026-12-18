// node dist/dump-diags.js <MIRAGE dir> <out.tsv>: every diagnostic (file, line, severity, code, message, source line)
import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
import { mergeEngineConstants } from '../src/core/engineConsts';
const [root, out] = process.argv.slice(2);
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
mergeEngineConstants(nat.catalog, JSON.parse(fs.readFileSync(path.join(__dirname, '../data/engine_constants.json'), 'utf8')));   // as the language server does
const prog = new Program(nat.catalog, nat.exe);
const files: string[] = [];
(function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.usl')) files.push(p); } })(root);
for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
const rows: string[] = [];
for (const f of files) {
  const src = fs.readFileSync(f, 'latin1'); const lines = src.split('\n');
  for (const d of prog.check(f, { ...DEFAULT_OPTIONS }).diags) {
    const line = src.slice(0, d.start).split('\n').length;
    rows.push([path.relative(root, f), line, d.severity, d.code ?? '', d.message.replace(/\t/g, ' '), (lines[line - 1] ?? '').trim().slice(0, 160).replace(/\t/g, ' ')].join('\t'));
  }
}
fs.writeFileSync(out, rows.join('\n'));
console.log(files.length, 'files', rows.length, 'diagnostics');

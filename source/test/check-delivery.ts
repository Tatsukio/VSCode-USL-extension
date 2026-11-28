// Checks delivered .usl files: each delivery folder is laid over the corpus, only diagnostics in its own files are shown.
import * as fs from 'fs'; import * as path from 'path';
import { Program, relOf } from '../src/core/analyzer';
const corpus = process.argv[2]; const delivRoot = process.argv[3]; const folders = process.argv.slice(4);
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.usl')) out.push(p); } return out; };
const base = walk(corpus, []).filter(f => !/paragames/i.test(f));
const lib = process.env.USL_LIB ? walk(process.env.USL_LIB, []) : [];
for (const folder of folders) {
  const mine = walk(path.join(delivRoot, folder), []).filter(f => /GameFiles\/Basic\/Data\/MIRAGE\//.test(f));
  if (!mine.length) continue;
  const rel = new Set(mine.map(f => f.split('GameFiles/Basic/Data/MIRAGE/')[1]));
  const prog = new Program(nat.catalog, nat.exe);
  for (const f of base) { const r = f.split('GameFiles/Basic/Data/MIRAGE/')[1]; if (!rel.has(r)) prog.setFile(f, f, fs.readFileSync(f, 'latin1')); }
  for (const f of mine) prog.setFile(f, corpus + '/GameFiles/Basic/Data/MIRAGE/' + f.split('GameFiles/Basic/Data/MIRAGE/')[1], fs.readFileSync(f, 'latin1'));
  for (const f of lib) prog.setFile('lib:' + f, f, fs.readFileSync(f, 'latin1'), undefined, true);
  const out: string[] = [];
  for (const f of mine) {
    const src = fs.readFileSync(f, 'latin1');
    for (const d of prog.check(f).diags) if (d.severity === 'error' || (d.severity === 'warning' && ['noeffect', 'deadcode', 'selfinit', 'return'].includes(d.code ?? ''))) {
      const line = src.slice(0, d.start).split('\n').length;
      if (/MIRAGE|v[0-9]/.test(src.split('\n').slice(Math.max(0, line - 3), line + 2).join('\n')) || d.severity === 'error') out.push(`  ${path.basename(f)}:${line} [${d.severity}] ${d.message} | ${src.split('\n')[line - 1].trim().slice(0, 90)}`);
    }
  }
  console.log(`${folder}: ${out.length}`); out.slice(0, 12).forEach(l => console.log(l));
}

// node dist/empty-audit.js <ScriptsDir>: '== ""' / '!= ""' in code that the empty-string rewrite skips, with the other side's type
import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
const [dir] = process.argv.slice(2);
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const files = walk(dir); for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
const byTy: Record<string, number> = {};
for (const f of files) { const t = fs.readFileSync(f, 'latin1'); const r: any = prog.check(f, DEFAULT_OPTIONS);
  for (const m of r.emptyMiss ?? []) { byTy[m.ty] = (byTy[m.ty] ?? 0) + 1; console.log(m.ty.padEnd(14), path.basename(f) + ':' + (t.slice(0, m.start).split('\n').length), t.slice(m.start, m.end).replace(/\s+/g, ' ').slice(0, 110)); } }
console.log(byTy);

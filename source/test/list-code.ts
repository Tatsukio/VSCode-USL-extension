import * as fs from 'fs'; import * as path from 'path';
import { Program } from '../src/core/analyzer';
const root = process.argv[2]; const codes = process.argv[3].split(',');
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.usl') && !/paragames/i.test(p)) out.push(p); } return out; };
const files = walk(root, []);
for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
if (process.env.USL_LIB) for (const f of walk(process.env.USL_LIB, [])) prog.setFile('lib:' + f, f, fs.readFileSync(f, 'latin1'), undefined, true);
for (const f of files) { const src = fs.readFileSync(f, 'latin1'); for (const d of prog.check(f).diags) if (codes.includes(d.code ?? '')) { const line = src.slice(0, d.start).split('\n').length; console.log(`${f.split('MIRAGE/')[1]}:${line} ${d.code} ${d.message} | ${src.split('\n')[line - 1].trim().slice(0, 100)}`); } }

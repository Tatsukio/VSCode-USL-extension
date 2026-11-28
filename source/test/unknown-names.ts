import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
const root = process.argv[2]; const code = process.argv[3] || 'unknown';
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.usl')) out.push(p); } return out; };
const files = walk(root, []);
for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
if (process.env.USL_LIB) for (const f of walk(process.env.USL_LIB, [])) prog.setFile(f, f, fs.readFileSync(f, 'latin1'), undefined, true);
const c: Record<string, number> = {};
for (const f of files) for (const d of prog.check(f).diags) if (d.code === code) { const k = (prog.files.get(f)!.branch) + ' ' + d.message + ' ' + (f.includes('Paragames') ? 'PARAGAMES' : path.basename(f)); c[k] = (c[k] ?? 0) + 1; }
console.log(Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => v + ' ' + k).join('\n'));

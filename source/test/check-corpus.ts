import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
const root = process.argv[2]; const filt = process.argv[3] ?? '';
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const files: string[] = [];
(function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.usl') && !/paragames/i.test(p)) files.push(p); } })(root);
for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
const lib = process.env.USL_LIB; if (lib) { const lf: string[] = []; (function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.usl')) lf.push(p); } })(lib); for (const f of lf) prog.setFile(f, f, fs.readFileSync(f, 'latin1'), undefined, true); console.log('library files', lf.length); }
const t0 = Date.now(); const by: Record<string, { n: number; ex: string[] }> = {}; let total = 0; const sev: Record<string, number> = {};
for (const f of files) {
  const { diags } = prog.check(f, { ...DEFAULT_OPTIONS });
  const src = fs.readFileSync(f, 'latin1');
  for (const d of diags) {
    total++; sev[d.severity] = (sev[d.severity] ?? 0) + 1;
    const key = d.severity[0] + ' ' + d.message.replace(/'[^']*'/g, "'_'").replace(/\b(int|real|bool|string|bitset|vec3|char|void|null|\^?[A-Z]\w*(\.\w+)?|array [\w^]+)\b/g, 'T');
    const b = by[key] ??= { n: 0, ex: [] }; b.n++;
    const line = src.slice(0, d.start).split('\n').length;
    if (b.ex.length < 3 && (!filt || key.includes(filt))) b.ex.push(`${path.relative(root, f).replace('GameFiles/Basic/Data/', '')}:${line}: ${d.message} | ${src.split('\n')[line - 1].trim().slice(0, 110)}`);
  }
}
console.log(`${files.length} files, ${total} diags`, sev, `${Date.now() - t0} ms`);
for (const [k, v] of Object.entries(by).sort((a, b) => b[1].n - a[1].n)) { if (filt && !k.includes(filt)) continue; console.log(`${v.n}\t${k}`); for (const e of v.ex) console.log('\t\t' + e); }

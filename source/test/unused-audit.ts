import * as fs from 'fs'; import * as path from 'path';
import { Program } from '../src/core/analyzer';
const root = process.argv[2];
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.usl') && !/paragames/i.test(p)) out.push(p); } return out; };
const files = walk(root, []);
for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
let missed = 0, reported = 0, heur = 0; const ex: string[] = [];
for (const f of files) {
  const sf = prog.files.get(f)!; const { diags } = prog.check(f);
  const rep = new Set(diags.filter(d => d.code === 'unused').map(d => d.start)); reported += rep.size;
  const visit = (c: any) => { for (const m of c.members) { if (m.kind === 'class') visit(m); if (m.kind !== 'proc') continue;
    const body = sf.text.slice(m.start, m.end).replace(/\/\/.*$/gm, '');
    const locals: any[] = []; const ws = (st: any) => { if (!st || typeof st !== 'object') return; if (st.kind === 'local') locals.push(...st.decls); for (const v of Object.values(st)) if (Array.isArray(v)) v.forEach(ws); else if (v && typeof v === 'object' && (v as any).kind) ws(v); if (st.branches) st.branches.forEach((b: any) => b.body.forEach(ws)); if (st.cases) st.cases.forEach((c2: any) => c2.body.forEach(ws)); };
    m.body.forEach(ws);
    for (const d of locals) { const n = (body.match(new RegExp('\\b' + d.name + '\\b', 'g')) || []).length; if (n === 1) { heur++; if (!rep.has(d.nameRange.start)) { missed++; if (ex.length < 8) ex.push(f.split('MIRAGE/')[1] + ' ' + d.name); } } }
  } }; sf.ast.classes.forEach(visit);
}
console.log({ reported, heuristicNeverMentioned: heur, missed }, ex);

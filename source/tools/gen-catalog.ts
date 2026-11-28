// Builds data/natives.json from a script corpus (MIRAGE): every engine (native) class member the scripts use,
// with argument counts, argument types and return types inferred from how the results are used.
import * as fs from 'fs'; import * as path from 'path';
import { Program, Catalog, CatClass, Learner, Branch, DEFAULT_OPTIONS } from '../src/core/analyzer';
import { Ty, tyStr, PRIM_NAMES } from '../src/core/types';

const root = process.argv[2]; const out = process.argv[3];
const exeRaw = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/exe_names_raw.json'), 'utf8'));
const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.usl')) out.push(p); } return out; };
const files = walk(root, []).filter(f => !/paragames/i.test(f));
const libFiles = process.env.USL_LIB ? walk(process.env.USL_LIB, []) : [];

type M = { call: number; field: number; stat: number; inst: number; arities: Map<number, number>; args: Map<number, Map<string, number>[]>; ret: Map<string, number>; retBy: Map<number, Map<string, number>>; n: number };
let catalog: Catalog = { branches: {}, builtins: {} };
for (let pass = 0; pass < 4; pass++) {
  const data = new Map<string, Map<string, Map<string, M>>>(); // branch -> cls -> member
  const get = (b: string, cls: string, name: string): M => {
    const key = PRIM_NAMES.has(cls) || cls === 'array' || cls === 'procref' ? '#builtin' : b;
    let bm = data.get(key); if (!bm) data.set(key, bm = new Map());
    let cm = bm.get(cls); if (!cm) bm.set(cls, cm = new Map());
    let m = cm.get(name); if (!m) cm.set(name, m = { call: 0, field: 0, stat: 0, inst: 0, arities: new Map(), args: new Map(), ret: new Map(), retBy: new Map(), n: 0 });
    return m;
  };
  const learner: Learner = {
    member(b: Branch, cls, name, info) {
      const m = get(b, cls, name); m.n++;
      if (info.call) { m.call++; m.arities.set(info.args.length, (m.arities.get(info.args.length) ?? 0) + 1);
        let a = m.args.get(info.args.length); if (!a) m.args.set(info.args.length, a = info.args.map(() => new Map()));
        info.args.forEach((t, i) => { const s = tyStr(t); if (s !== '?' && s !== 'null' && !s.startsWith('proc ')) a![i].set(s, (a![i].get(s) ?? 0) + 1); });
      } else m.field++;
      if (info.isStatic) m.stat++; else m.inst++;
    },
    ret(b: Branch, src, ty: Ty) { const s = tyStr(ty); if (s === '?' || s === '?value' || s === 'null' || s.startsWith('proc ')) return; const m = get(b, src.cls, src.member); m.ret.set(s, (m.ret.get(s) ?? 0) + 1);
      if (src.arity !== undefined && src.arity >= 0) { let rb = m.retBy.get(src.arity); if (!rb) m.retBy.set(src.arity, rb = new Map()); rb.set(s, (rb.get(s) ?? 0) + 1); } },
  };
  const prog = new Program(catalog, exeRaw);
  prog.learner = learner;
  for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
  for (const f of libFiles) prog.setFile(f, f, fs.readFileSync(f, 'latin1'), undefined, true);
  for (const f of [...files, ...libFiles]) prog.check(f, { ...DEFAULT_OPTIONS });
  const next: Catalog = { branches: {}, builtins: {} };
  // the most frequent type, if it is clearly the type (>= 80% of the evidence)
  const best = (m: Map<string, number>) => { let b = ''; let n = 0; let t = 0; for (const [k, v] of m) { t += v; if (v > n) { b = k; n = v; } } return b && n >= 0.8 * t ? b : undefined; };
  for (const [b, bm] of data) {
    const classes: Record<string, CatClass> = {};
    for (const [cls, cm] of bm) {
      const cc: CatClass = { members: {} };
      for (const [name, m] of cm) {
        if (name === '#type') continue;
        const arities = [...m.arities.keys()].sort((x, y) => x - y);
        const params: Record<string, string[]> = {};
        for (const [ar, a] of m.args) params[ar] = a.map(x => best(x) ?? '?');
        let retBy: Record<string, string> | undefined;
        if (m.retBy.size > 1) { retBy = {}; for (const [ar, rb] of m.retBy) { const t = best(rb); if (t) retBy[ar] = t; } }
        const prev = (b === '#builtin' ? catalog.builtins[cls] : catalog.branches[b]?.classes[cls])?.members[name];
        cc.members[name] = { kind: m.call >= m.field ? 'method' : 'field', static: m.stat > m.inst || undefined, arities, ret: best(m.ret) ?? prev?.ret, retBy: retBy ?? prev?.retBy, params: Object.keys(params).length ? params : undefined, n: m.n };
      }
      classes[cls] = cc;
    }
    if (b === '#builtin') next.builtins = classes; else next.branches[b] = { classes, names: [] };
  }
  catalog = next;
  let withRet = 0, total = 0;
  for (const b of Object.values(catalog.branches)) for (const c of Object.values(b.classes)) for (const m of Object.values(c.members)) { total++; if (m.ret) withRet++; }
  console.log(`pass ${pass}: ${total} members, ${withRet} with a return type`);
}
const exe = { client: exeRaw.client, server: exeRaw.server };
fs.writeFileSync(out, JSON.stringify({ catalog, exe }));
console.log('written', out, fs.statSync(out).size);

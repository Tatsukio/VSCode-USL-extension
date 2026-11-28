import * as fs from 'fs'; import * as path from 'path';
import { parse } from '../src/core/parser';
const roots = process.argv.slice(2);
const walk = (d: string, o: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, o); else if (p.endsWith('.usl')) o.push(p); } return o; };
const stats = new Map<string, Map<string, number>>();
const ex = new Map<string, string[]>();
const add = (kind: string, t: any, name: string, isRef = false, isStatic = false, isConst = false) => {
  const ty = (t.isArray ? 'array ' : '') + '^'.repeat(t.ptr) + (t.prefix.includes('^array') ? '[^array]' : '') + t.name;
  // strip scope prefix
  let scope = '', n = name;
  const m = /^(ms_|m_|p_|g_)(.*)$/.exec(name); if (m) { scope = m[1]; n = m[2]; }
  const pre = (/^([a-z]+)/.exec(n) || ['', ''])[1];
  const key = `${kind}|${isRef ? 'ref ' : ''}${isConst ? 'const ' : ''}${ty}`;
  const mm = stats.get(key) ?? new Map(); mm.set(scope + pre, (mm.get(scope + pre) ?? 0) + 1); stats.set(key, mm);
  const k2 = key + '|' + scope + pre; if (!ex.has(k2)) ex.set(k2, []); if (ex.get(k2)!.length < 2) ex.get(k2)!.push(name);
};
const visitStmts = (ss: any[]) => { for (const s of ss ?? []) { if (!s) continue; if (s.kind === 'local') for (const d of s.decls) add('local', d.type, d.name, false, d.mods?.isStatic, d.isConst);
  for (const k of ['body', 'elseBody']) if (Array.isArray(s[k])) visitStmts(s[k]);
  if (s.branches) for (const b of s.branches) visitStmts(b.body); if (s.cases) for (const c of s.cases) visitStmts(c.body); } };
const visitClass = (c: any) => { for (const m of c.members) { if (m.kind === 'var') add('member', m.type, m.name, false, m.mods.isStatic, m.isConst);
  else if (m.kind === 'proc') { for (const p of m.params) add('param', p.type, p.name, p.isRef); visitStmts(m.body); } else if (m.kind === 'class') visitClass(m); } };
for (const r of roots) for (const f of walk(r, [])) { const ast = parse(fs.readFileSync(f, "latin1")) as any; for (const c of ast.classes) if (c.kind === 'class') visitClass(c); }
const rows = [...stats].map(([k, m]) => [k, [...m].sort((a, b) => b[1] - a[1])] as const).sort((a, b) => b[1].reduce((s, x) => s + x[1], 0) - a[1].reduce((s, x) => s + x[1], 0));
for (const [k, m] of rows) console.log(k.padEnd(40), m.slice(0, 5).map(([p, n]) => `${p}:${n}`).join('  '));

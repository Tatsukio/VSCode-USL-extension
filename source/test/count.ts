import * as fs from 'fs'; import * as path from 'path';
import { parse } from '../src/core/parser';
const root = process.argv[2]; let procs = 0, classes = 0, ends = 0, ecl = 0;
(function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.usl')) {
  const src = fs.readFileSync(p, 'latin1'); const ast = parse(src);
  const toks = require('../src/core/lexer').lex(src).tokens as any[];
  ends += toks.filter(t => t.kind==='kw' && /^end(proc|constructor|destructor)$/.test(t.text)).length; ecl += toks.filter(t => t.text==='endclass').length;
  const walkC = (c: any) => { classes++; for (const m of c.members) { if (m.kind === 'proc') procs++; if (m.kind === 'class') walkC(m); } };
  ast.classes.forEach(walkC);
} } })(root);
console.log({ procs, ends, classes, ecl });

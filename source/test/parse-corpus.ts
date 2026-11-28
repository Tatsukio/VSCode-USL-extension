import * as fs from 'fs'; import * as path from 'path';
import { parse } from '../src/core/parser';
const root = process.argv[2];
const files: string[] = [];
(function walk(d: string) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.usl')) files.push(p); } })(root);
let nerr = 0; const t0 = Date.now(); const byMsg: Record<string, number> = {};
for (const f of files) {
  const src = fs.readFileSync(f, 'latin1');
  const ast = parse(src);
  for (const e of ast.errors) {
    nerr++; const line = src.slice(0, e.start).split('\n').length;
    const k = e.message.replace(/'[^']*'/g, "'_'"); byMsg[k] = (byMsg[k] || 0) + 1;
    if (nerr <= 40) console.log(`${path.relative(root, f)}:${line}: ${e.message}  | ${src.split('\n')[line - 1]?.trim().slice(0, 90)}`);
  }
}
console.log(`${files.length} files, ${nerr} errors, ${Date.now() - t0} ms`); console.log(byMsg);

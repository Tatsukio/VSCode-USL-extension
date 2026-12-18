// node dist/comment-audit.js <ScriptsDir>: '== ""' / '!= ""' / '= "";' left in comments after the comment rewrite
import * as fs from 'fs'; import * as path from 'path';
import { Program } from '../src/core/analyzer';
import { commentEmptyEdits, applyEdits } from '../src/core/fixes';
import { lex } from '../src/core/lexer';
const [dir] = process.argv.slice(2);
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const files = walk(dir); for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
const fns = prog.stringFunctionNames();
let done = 0, left = 0;
for (const f of files) {
  const t = fs.readFileSync(f, 'latin1');
  const ed = commentEmptyEdits(t, lex(t).comments, fns); done += ed.length;
  const t2 = applyEdits(t, ed);
  for (const c of lex(t2).comments) { const s = t2.slice(c.start, c.end); const re = /(==|!=)\s*""|""\s*(==|!=)|[^=!<>]=\s*""\s*;/g; let m; while ((m = re.exec(s))) { left++; console.log(path.basename(f) + ':' + (t2.slice(0, c.start + m.index).split('\n').length), s.slice(Math.max(0, m.index - 50), m.index + 12).replace(/\s+/g, ' ')); } }
}
console.log('rewritten', done, 'left', left);

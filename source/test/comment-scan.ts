// node dist/comment-scan.js <dir>...: comment lines that look like code but are not formatted as code (reason per line)
import * as fs from 'fs'; import * as path from 'path';
import { commentCodes } from '../src/core/fixes';
import { lex } from '../src/core/lexer';
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const looksCode = (s: string) => /;\s*$/.test(s) || /\b(if|elseif|for|while|iterloop|return|var|endif|endfor|endwhile|then|do)\b/.test(s) && /[();=]/.test(s) || /\w\s*\(.*\)\s*;/.test(s) || /^\s*[A-Za-z_][\w.^\[\]]*\s*(=|\+=|-=)\s*[^=]/.test(s);
let rec = 0, miss = 0;
const out: string[] = [];
for (const dir of process.argv.slice(2)) for (const f of walk(dir)) {
  const t = fs.readFileSync(f, 'latin1').replace(/\r\n/g, '\n');
  const lx = lex(t);
  const cc = commentCodes(t, lx.comments);
  const got = new Set(cc.map(c => t.lastIndexOf('\n', c.start) + 1));
  rec += cc.length;
  for (const c of lx.comments) {
    let ls = c.start;
    while (ls < c.end) {
      let le = t.indexOf('\n', ls); if (le < 0 || le > c.end) le = c.end;
      const lineStart = t.lastIndexOf('\n', ls) + 1;
      const s = t.slice(ls, le).replace(/^\s*(\/\/+|\/\*+|\*+\/?)/, '').replace(/\*\/\s*$/, '');
      if (!got.has(lineStart) && s.trim().length > 3 && looksCode(s)) { miss++; out.push(path.relative(process.argv[2], f) + ':' + t.slice(0, ls).split('\n').length + '\t' + s.trim().slice(0, 160)); }
      ls = le + 1;
    }
  }
}
fs.writeFileSync('/tmp/claude-0/comment-miss.tsv', out.join('\n'));
console.log('recognized', rec, 'missed', miss);

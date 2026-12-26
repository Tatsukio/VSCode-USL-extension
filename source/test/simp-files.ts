// node dist/simp-files.js <ScriptsDir> <file...> : Format with the extension's default settings (simplify + layout), in place
import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
import { formatEdits, simplifyEdits, applyEdits } from '../src/core/fixes';
const [dir, ...targets] = process.argv.slice(2);
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const tnames = targets.map(t => path.resolve(t));
for (const f of walk(dir)) if (!tnames.includes(path.resolve(f))) prog.setFile(f, f, fs.readFileSync(f, 'latin1').replace(/\r\n/g, '\n'));
for (const f of tnames) prog.setFile(f, f, fs.readFileSync(f, 'latin1').replace(/\r\n/g, '\n'));
const fo = { indent: '\t', innerSpaces: 'keep' as const, tabSize: 4, alignMembers: true, operatorSpaces: true, keywordSpaces: 'around' as const, commaSpaces: true, statementSpaces: true, commentCode: true };
for (const f of tnames) {
  const raw = fs.readFileSync(f, 'latin1'); const crlf = raw.includes('\r\n'); const t = raw.replace(/\r\n/g, '\n');
  const res = prog.check(f, DEFAULT_OPTIONS);
  const s = simplifyEdits(t, res.file!.ast.classes, res, { returnParens: true, boolCompares: true, emptyStrings: true, defaultInits: true, constructorDefaults: true, emptyStringsInComments: true, stringFunctions: prog.stringFunctionNames(), emptyConstructors: true, baseInfo: prog.baseProcInfo(res.file!), commentCode: true });
  const t1 = applyEdits(t, s);
  const r = formatEdits(t1, fo);
  if (r.skipped) { console.log('skipped', f, r.skipped); continue; }
  const o = applyEdits(t1, r.edits);
  fs.writeFileSync(f, crlf ? o.replace(/\n/g, '\r\n') : o, 'latin1');
  console.log(path.basename(f), s.length, r.edits.length);
}

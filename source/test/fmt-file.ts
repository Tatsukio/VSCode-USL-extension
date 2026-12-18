// node dist/fmt-file.js <file.usl> [--check]: format one file in place (master MIRAGE style: keywordSpaces around, operator spaces, aligned members)
import * as fs from 'fs';
import { formatEdits, applyEdits } from '../src/core/fixes';
const [f, flag] = process.argv.slice(2);
const t = fs.readFileSync(f, 'latin1');
const crlf = t.includes('\r\n'); const tn = t.replace(/\r\n/g, '\n');
const r = formatEdits(tn, { indent: '\t', innerSpaces: 'keep', tabSize: 4, alignMembers: true, operatorSpaces: true, keywordSpaces: 'around', iterloopSpace: false });
if (r.skipped) { console.log('skipped', r.skipped); process.exit(1); }
console.log(f, r.edits.length, 'edits');
if (flag !== '--check') { const o = applyEdits(tn, r.edits); fs.writeFileSync(f, crlf ? o.replace(/\n/g, '\r\n') : o, 'latin1'); }

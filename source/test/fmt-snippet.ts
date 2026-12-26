// node dist/fmt-snippet.js <file>: print the formatted text of a snippet file
import * as fs from 'fs';
import { formatEdits, applyEdits } from '../src/core/fixes';
const t = fs.readFileSync(process.argv[2], 'latin1').replace(/\r\n/g, '\n');
const r = formatEdits(t, { indent: '\t', innerSpaces: 'keep', tabSize: 4, alignMembers: true, operatorSpaces: true, keywordSpaces: 'around', iterloopSpace: false, commaSpaces: true, statementSpaces: true, commentCode: true });
if (r.skipped) { console.log('skipped', r.skipped); process.exit(1); }
process.stdout.write(applyEdits(t, r.edits));

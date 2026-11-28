import { Program } from '../src/core/analyzer';
import * as fs from 'fs'; import * as path from 'path';
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const src = fs.readFileSync(process.argv[2], 'utf8');
const prog = new Program(nat.catalog, nat.exe);
prog.setFile('a', process.argv[3] ?? '/x/Scripts/Server/a.usl', src);
for (const d of prog.check('a').diags) { const line = src.slice(0, d.start).split('\n').length; console.log(`${line}: [${d.severity}] ${d.message}`); }

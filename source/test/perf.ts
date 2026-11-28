import * as fs from 'fs'; import * as path from 'path';
import { Program } from '../src/core/analyzer';
const root = process.argv[2];
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const prog = new Program(nat.catalog, nat.exe);
const walk = (d: string, out: string[]) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.usl')) out.push(p); } return out; };
for (const f of walk(root, [])) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
const big = walk(root, []).filter(f => /FightingObj\.usl$/.test(f))[0];
const txt = fs.readFileSync(big, 'latin1');
prog.check(big);
for (let i = 0; i < 3; i++) { const t0 = Date.now(); prog.setFile(big, big, txt + ' '); const t1 = Date.now(); prog.check(big); console.log('reparse', t1 - t0, 'ms; index+check', Date.now() - t1, 'ms'); }

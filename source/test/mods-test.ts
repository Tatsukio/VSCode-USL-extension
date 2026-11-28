// node dist/mods-test.js <workspaceDir> [libScriptsDir] [mods,comma] : checks all workspace files with / without the load order
import * as fs from 'fs'; import * as path from 'path';
import { Program, DEFAULT_OPTIONS } from '../src/core/analyzer';
import { computeAllLoadOrders, findDataDir } from '../src/core/mods';
const [ws, lib, mods] = process.argv.slice(2);
const nat = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/natives.json'), 'utf8'));
const walk = (d: string, out: string[] = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory() && !e.name.startsWith('.')) walk(p, out); else if (/\.usl$/i.test(p)) out.push(p); } return out; };
const files = walk(ws);
function run(useOrder: boolean) {
  const prog = new Program(nat.catalog, nat.exe);
  for (const f of files) prog.setFile(f, f, fs.readFileSync(f, 'latin1'));
  const libData: string[] = [];
  if (lib) { for (const f of walk(lib)) prog.setFile('lib:' + f, f, fs.readFileSync(f, 'latin1'), undefined, true); libData.push(path.dirname(path.dirname(path.resolve(lib)))); }
  if (useOrder) {
    const dd = findDataDir([ws, ...libData])!;
    const all = computeAllLoadOrders(dd, libData.filter(d => d !== dd), mods ? mods.split(',') : undefined); const lo = all.main; console.log('others', all.others.map(o => o.active.map(m => m.id).join('>') + ' own ' + o.ownDirs.join(',')));
    console.log('data', dd, 'active', lo.active.map(m => m.id).join(' > '), 'notes', lo.notes);
    for (const u of lo.units) console.log(' ', u.name, u.ini, u.files.length, 'files; missing', u.missing.length, u.missing.slice(0, 4).join(' '));
    for (const l of [lo, ...all.others]) for (const u of l.units) for (const f of u.files) if (!prog.files.has(f) && !prog.files.has('lib:' + f)) prog.setFile('lib:' + f, f, fs.readFileSync(f, 'latin1'), undefined, true);
    prog.setLoadOrders([{ units: lo.units, dirs: lo.modDirs, replaced: lo.replaced }, ...all.others.map(o => ({ units: o.units, dirs: o.ownDirs, replaced: o.replaced }))]);
  }
  const by: Record<string, number> = {}; const ex: string[] = []; let notc = 0;
  for (const f of files) for (const d of prog.check(f, DEFAULT_OPTIONS).diags) {
    if (d.code === 'notCompiled') { notc++; continue; }
    if (d.severity !== 'error' && !/also defined/.test(d.message)) continue;
    const k = path.relative(ws, f).split(path.sep).slice(0, 3).join('/') + ' | ' + d.message.replace(/'[^']*'/g, "'_'"); by[k] = (by[k] ?? 0) + 1;
    if (ex.length < 40 && new RegExp(process.env.EXF ?? "MIRAGE").test(f)) ex.push(path.relative(ws, f) + ': ' + d.message);
  }
  console.log(useOrder ? 'WITH load order' : 'WITHOUT load order', 'notCompiled hints', notc, by); for (const e of ex) console.log('   ', e);
}
run(false); run(true);

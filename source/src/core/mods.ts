// Mod load order: reads Data/Info/*.info and the script lists (Game.ini, Server.ini, Ai.ini, Leveleditor.ini) the way
// the game does, so that only the files the game really compiles are indexed together.
import * as fs from 'fs';
import * as path from 'path';
import type { Branch } from './analyzer';

export interface ModRule { from: string; to: string; }   // virtual dirs, lower case, ending in '/'
export interface ModInfo { id: string; file: string; requires: string[]; excludes: string[]; type: string; priority: number; rules: ModRule[]; info: string; version: string; }
export interface Unit { name: string; branch: Branch; ini: string; files: string[]; missing: string[]; }
export interface LoadOrder {
  dataDir: string;
  available: ModInfo[];
  active: ModInfo[];          // highest first
  units: Unit[];
  modDirs: string[];          // physical folders of the active mods and of Base (all files below them take part)
  ownDirs: string[];          // physical folders of the mods that were asked for (not the ones they require)
  replaced: Map<string, string>; // physical file -> physical file that the game uses instead
  notes: string[];
}

export const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();

// ------------------------------------------------------------ case-insensitive file lookup
class FsCache {
  private dirs = new Map<string, Map<string, string> | null>();
  list(dir: string): Map<string, string> | null {
    let m = this.dirs.get(dir);
    if (m !== undefined) return m;
    try { m = new Map(fs.readdirSync(dir).map(n => [n.toLowerCase(), n] as [string, string])); } catch { m = null; }
    this.dirs.set(dir, m);
    return m;
  }
  // the real path of base/rel (rel in any case), or undefined
  resolve(base: string, rel: string): string | undefined {
    let cur = base;
    for (const part of rel.split('/').filter(Boolean)) {
      const real = this.list(cur)?.get(part.toLowerCase());
      if (!real) return undefined;
      cur = path.join(cur, real);
    }
    return cur;
  }
}

export function parseInfo(file: string, text: string): ModInfo | undefined {
  const m: ModInfo = { id: '', file, requires: [], excludes: [], type: 'add-on', priority: 0, rules: [], info: '', version: '' };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) continue;
    const [key, ...rest] = line.split(/\s+/);
    const val = rest.join(' ');
    switch (key.toLowerCase()) {
      case 'id': m.id = rest[0] ?? ''; break;
      case 'requires': m.requires.push(...rest); break;
      case 'excludes': m.excludes.push(...rest); break;
      case 'type': m.type = val; break;
      case 'priority': m.priority = parseInt(rest[0], 10) || 0; break;
      case 'info': m.info = val; break;
      case 'version': m.version = val; break;
      case 'tryfilereplace': if (rest.length >= 3) m.rules.push({ from: dirKey(rest[1]), to: dirKey(rest[2]) }); break;
    }
  }
  return m.id ? m : undefined;
}
function dirKey(d: string) { let k = norm(d).replace(/^\/+/, ''); if (!k.endsWith('/')) k += '/'; return k; }

// the folder that holds Info/*.info: searched above and below the given folders
export function findDataDir(starts: string[]): string | undefined {
  const hasInfo = (d: string) => {
    try {
      const info = fs.readdirSync(d).find(n => n.toLowerCase() === 'info');
      return !!info && fs.readdirSync(path.join(d, info)).some(n => n.toLowerCase().endsWith('.info'));
    } catch { return false; }
  };
  for (const s of starts) {
    let d = path.resolve(s);
    for (let i = 0; i < 6; i++) { if (hasInfo(d)) return d; const p = path.dirname(d); if (p === d) break; d = p; }
  }
  for (const s of starts) {
    const queue: [string, number][] = [[path.resolve(s), 0]];
    while (queue.length) {
      const [d, depth] = queue.shift()!;
      if (hasInfo(d)) return d;
      if (depth >= 4) continue;
      let ents: fs.Dirent[] = [];
      try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { /* */ }
      for (const e of ents) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && !/^scripts$/i.test(e.name)) queue.push([path.join(d, e.name), depth + 1]);
    }
  }
  return undefined;
}

const UNITS: { name: string; branch: Branch; ini: string }[] = [
  { name: 'Game.ini', branch: 'Game', ini: 'data/base/scripts/game/game.ini' },
  { name: 'Server.ini', branch: 'Server', ini: 'data/base/scripts/server/server.ini' },
  { name: 'Ai.ini', branch: 'Ai', ini: 'data/base/scripts/ai/ai.ini' },
  { name: 'Leveleditor.ini', branch: 'leveled', ini: 'data/leveled/scripts/leveleditor.ini' },
];

function joinVirtual(dir: string, rel: string): string {
  const out: string[] = [];
  for (const p of (dir + norm(rel)).split('/')) {
    if (!p || p === '.') continue;
    if (p === '..') out.pop(); else out.push(p);
  }
  return out.join('/');
}

/**
 * @param dataDir   folder with Info/ (e.g. ParaWorld/Data)
 * @param extraData other Data folders (e.g. the one holding usl.gameScriptFolders' Base/Scripts); used after dataDir
 * @param wanted    mod ids to activate; undefined = automatic (MIRAGE if it exists)
 */
export function computeLoadOrder(dataDir: string, extraData: string[], wanted: string[] | undefined): LoadOrder {
  const fsc = new FsCache();
  const notes: string[] = [];
  const infoDir = fsc.resolve(dataDir, 'info')!;
  const available: ModInfo[] = [];
  for (const [, n] of fsc.list(infoDir) ?? []) {
    if (!n.toLowerCase().endsWith('.info')) continue;
    const f = path.join(infoDir, n);
    try { const m = parseInfo(f, fs.readFileSync(f, 'latin1')); if (m) available.push(m); } catch { /* */ }
  }
  available.sort((a, b) => a.id.localeCompare(b.id));
  const byId = new Map(available.map(m => [m.id.toLowerCase(), m]));

  let ids = wanted && wanted.length ? wanted : (byId.has('mirage') ? ['MIRAGE'] : []);
  const active: ModInfo[] = [];
  const add = (id: string, by?: string) => {
    const m = byId.get(id.toLowerCase());
    if (!m) { if (!by) notes.push(`Mod '${id}' has no .info file in ${infoDir}`); return; }   // e.g. BoosterPack3: part of the game
    if (active.includes(m)) return;
    active.push(m);
    for (const r of m.requires) add(r, m.id);
  };
  for (const id of ids) add(id);
  for (const m of active) for (const x of m.excludes) if (active.some(o => o.id.toLowerCase() === x.toLowerCase())) notes.push(`Mod '${m.id}' excludes '${x}', but both are active`);
  // order: higher priority first; a mod always comes before the mods it requires
  const reqs = (m: ModInfo, seen = new Set<ModInfo>()): Set<ModInfo> => {
    for (const r of m.requires) { const o = byId.get(r.toLowerCase()); if (o && !seen.has(o)) { seen.add(o); reqs(o, seen); } }
    return seen;
  };
  active.sort((a, b) => reqs(a).has(b) ? -1 : reqs(b).has(a) ? 1 : (b.priority - a.priority) || a.id.localeCompare(b.id));

  // top-level folders: data/<name>/... -> physical
  // (a folder can exist in several Data folders, e.g. Base with GSF files in the mod repository and Base/Scripts in the game)
  const tops = new Map<string, string[]>();
  for (const d of [dataDir, ...extraData]) for (const [low, n] of fsc.list(d) ?? []) { try { if (fs.statSync(path.join(d, n)).isDirectory()) { const l = tops.get(low) ?? []; l.push(path.join(d, n)); tops.set(low, l); } } catch { /* */ } }
  const phys = (v: string): string | undefined => {
    const m = /^data\/([^/]+)\/?(.*)$/.exec(v);
    if (!m) return undefined;
    for (const top of tops.get(m[1]) ?? []) { const p = fsc.resolve(top, m[2]); if (p) return p; }
    return undefined;
  };
  // all candidates for a virtual path, the one the game uses first
  const candidates = (v: string): string[] => {
    const out: string[] = [];
    for (const m of active) for (const r of m.rules) if (v.startsWith(r.from)) { const p = phys(r.to + v.slice(r.from.length)); if (p && !out.includes(p)) out.push(p); }
    const p = phys(v); if (p && !out.includes(p)) out.push(p);
    return out;
  };

  const replaced = new Map<string, string>();
  const units: Unit[] = [];
  for (const u of UNITS) {
    const ini = candidates(u.ini);
    if (!ini.length) continue;
    const dir = u.ini.slice(0, u.ini.lastIndexOf('/') + 1);
    const files: string[] = []; const missing: string[] = [];
    let text = '';
    try { text = fs.readFileSync(ini[0], 'latin1'); } catch { continue; }
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/\/\/.*$/, '').trim();
      if (!line || line.startsWith(';') || line.startsWith('#') || !/\.usl$/i.test(line)) continue;
      const c = candidates(joinVirtual(dir, line));
      if (!c.length) { missing.push(line); continue; }
      if (!files.includes(c[0])) files.push(c[0]);
      for (const l of c.slice(1)) if (!replaced.has(norm(l))) replaced.set(norm(l), c[0]);
    }
    units.push({ name: u.name, branch: u.branch, ini: ini[0], files, missing });
  }
  const modDirs: string[] = [];
  const physAll = (v: string): string[] => { const m = /^data\/([^/]+)\/?(.*)$/.exec(v); return m ? (tops.get(m[1]) ?? []).map(t => fsc.resolve(t, m[2])).filter((x): x is string => !!x) : []; };
  const pushDir = (v: string) => { for (const p of physAll(v)) if (!modDirs.includes(p)) modDirs.push(p); };
  for (const m of active) for (const r of m.rules) pushDir(r.to);
  const ownDirs: string[] = [];
  for (const id of ids) { const m = byId.get(id.toLowerCase()); if (m) for (const r of m.rules) for (const p of physAll(r.to)) if (!ownDirs.includes(p)) ownDirs.push(p); }
  pushDir('data/base/'); pushDir('data/leveled/');
  return { dataDir, available, active, units, modDirs, ownDirs, replaced, notes };
}

/** the active load order, plus one for each other mod on its own (to check that mod's files in its own context) */
export function computeAllLoadOrders(dataDir: string, extraData: string[], wanted: string[] | undefined): { main: LoadOrder; others: LoadOrder[] } {
  const main = computeLoadOrder(dataDir, extraData, wanted);
  const others: LoadOrder[] = [];
  for (const m of main.available) {
    if (main.active.includes(m) || main.active.some(a => a.id === m.id)) continue;
    try { const o = computeLoadOrder(dataDir, extraData, [m.id]); if (o.ownDirs.length && o.units.length) others.push(o); } catch { /* */ }
  }
  return { main, others };
}

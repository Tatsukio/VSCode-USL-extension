// The int constants of the engine classes (data/engine_constants.json, read from the exes' binding tables) with a
// description. mergeEngineConstants adds the ones the scripts never use to the native catalog, so hover, completion and
// the checker know them too.
import { Catalog } from './analyzer';

export interface EngineConst { value: number; branch: string; doc: string; uses: number; example: string; }
export interface EngineConsts { source: string; classes: Record<string, Record<string, EngineConst>>; }

const BRANCHES: Record<string, string[]> = { Client: ['Game', 'leveled'], Server: ['Server'], Ai: ['Ai'] };

export function mergeEngineConstants(cat: Catalog, ec: EngineConsts) {
  for (const [cls, consts] of Object.entries(ec.classes)) {
    for (const [name, c] of Object.entries(consts)) {
      for (const br of c.branch.split(/,\s*/)) for (const b of BRANCHES[br] ?? []) {
        const cb = cat.branches[b]; if (!cb) continue;
        const cc = cb.classes[cls] ?? (cb.classes[cls] = { members: {} });
        if (!cc.members[name]) cc.members[name] = { kind: 'field', static: true, arities: [], ret: 'int', n: 0 };
      }
    }
  }
}

// the constant 'name' of the engine class 'cls' ('CBlendAnimDesc' finds 'CObj.CBlendAnimDesc'); else the only class that
// has a constant of that name
export function findEngineConst(ec: EngineConsts, cls: string, name: string): { cls: string; c: EngineConst } | undefined {
  const direct = ec.classes[cls]?.[name];
  if (direct) return { cls, c: direct };
  const nested = Object.keys(ec.classes).filter(k => k.endsWith('.' + cls) && ec.classes[k][name]);
  if (nested.length === 1) return { cls: nested[0], c: ec.classes[nested[0]][name] };
  const any = Object.keys(ec.classes).filter(k => ec.classes[k][name]);
  if (any.length === 1) return { cls: any[0], c: ec.classes[any[0]][name] };
  return undefined;
}

export function engineConstDoc(cls: string, name: string, c: EngineConst): { code: string; doc: string } {
  const hex = c.value < 0 ? (c.value >>> 0).toString(16).toUpperCase() : c.value.toString(16).toUpperCase();
  const isFlag = c.value > 1 && (c.value & (c.value - 1)) === 0 || c.value < -1;
  return {
    code: `export const int ${cls}.${name} = ${c.value};`,
    doc: c.doc + (isFlag ? `\n\nValue ${c.value} = 0x${hex}.` : '') +
      `\n\n*Engine constant (${c.branch}), from the exe's binding table.` +
      (c.uses ? ` Used ${c.uses}× in the MIRAGE scripts, e.g. ${c.example}.*` : ' Not used in the MIRAGE scripts.*'),
  };
}

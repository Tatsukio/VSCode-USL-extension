// Type representation for the USL analyzer.

export type Ty =
  | { k: 'prim'; n: string }                       // int real bool string bitset vec3 vec2 color point rect char void
  | { k: 'class'; n: string; native: boolean }     // a value of a class type
  | { k: 'ptr'; to: Ty }
  | { k: 'array'; of: Ty }
  | { k: 'procref'; ret: Ty; params: Ty[] }
  | { k: 'null' }
  | { k: 'classref'; n: string; native: boolean }  // a class name used in an expression (static access)
  | { k: 'procs'; owner: string; name: string; native: boolean } // a procedure name (method group)
  | { k: 'unknown'; src?: NativeSrc };

export interface NativeSrc { cls: string; member: string; arity?: number; }

export const UNKNOWN: Ty = { k: 'unknown' };
export const T_INT: Ty = { k: 'prim', n: 'int' };
export const T_REAL: Ty = { k: 'prim', n: 'real' };
export const T_BOOL: Ty = { k: 'prim', n: 'bool' };
export const T_STRING: Ty = { k: 'prim', n: 'string' };
export const T_BITSET: Ty = { k: 'prim', n: 'bitset' };
export const T_VOID: Ty = { k: 'prim', n: 'void' };
export const T_CHAR: Ty = { k: 'prim', n: 'char' };
export const T_VEC3: Ty = { k: 'prim', n: 'vec3' };

export const PRIM_NAMES = new Set(['int', 'real', 'bool', 'string', 'bitset', 'vec3', 'vec2', 'color', 'point', 'rect', 'char', 'void', 'mat4']);

export function tyStr(t: Ty): string {
  switch (t.k) {
    case 'prim': return t.n;
    case 'class': return t.n;
    case 'ptr': return '^' + tyStr(t.to);
    case 'array': return 'array ' + tyStr(t.of);
    case 'procref': return 'procref<' + [t.ret, ...t.params].map(tyStr).join(',') + '>';
    case 'null': return 'null';
    case 'classref': return t.n;
    case 'procs': return 'proc ' + t.name;
    case 'unknown': return '?';
  }
}

export const isUnknown = (t: Ty) => t.k === 'unknown';
// types that come from the engine catalog are only inferred from how the scripts use them: no type errors from them
export const isSoft = (t: Ty) => !!(t as any).soft;
export function soften(t: Ty): Ty {
  switch (t.k) {
    case 'ptr': return { k: 'ptr', to: soften(t.to), soft: true } as unknown as Ty;
    case 'array': return { k: 'array', of: soften(t.of), soft: true } as unknown as Ty;
    default: return { ...t, soft: true } as unknown as Ty;
  }
}
export const isNum = (t: Ty) => t.k === 'prim' && (t.n === 'int' || t.n === 'real');

// Parse a catalog type string like '^CLevel', 'array ^CFoo', 'int', '?'.
export function parseTyStr(s: string | undefined, nativeClass: (n: string) => boolean): Ty {
  if (!s || s === '?') return UNKNOWN;
  s = s.trim();
  if (s.startsWith('^')) return { k: 'ptr', to: parseTyStr(s.slice(1), nativeClass) };
  if (s.startsWith('array ')) return { k: 'array', of: parseTyStr(s.slice(6), nativeClass) };
  if (s.startsWith('procref<')) {
    const inner = s.slice(8, -1); const parts = splitTop(inner).map(p => parseTyStr(p, nativeClass));
    return { k: 'procref', ret: parts[0] ?? T_VOID, params: parts.slice(1) };
  }
  if (s === 'null') return { k: 'null' };
  if (PRIM_NAMES.has(s)) return { k: 'prim', n: s };
  return { k: 'class', n: s, native: nativeClass(s) };
}

function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of s) {
    if (ch === '<') depth++; if (ch === '>') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export function sameTy(a: Ty, b: Ty): boolean { return tyStr(a) === tyStr(b); }

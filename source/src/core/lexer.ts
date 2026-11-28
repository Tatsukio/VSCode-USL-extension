// USL lexer. Produces tokens with offsets; comments are skipped (kept as ranges for folding only).

export type TokKind = 'ident' | 'kw' | 'int' | 'real' | 'bits' | 'string' | 'char' | 'op' | 'eof';

export interface Token {
  kind: TokKind;
  text: string;
  start: number; // offset
  end: number;
}

export interface LexError { start: number; end: number; message: string; }

export const KEYWORDS = new Set([
  'class', 'endclass', 'inherit', 'export', 'static', 'var', 'const', 'proc', 'endproc', 'ref',
  'constructor', 'endconstructor', 'destructor', 'enddestructor',
  'if', 'then', 'elseif', 'else', 'endif', 'for', 'cond', 'iter', 'do', 'endfor', 'while', 'endwhile',
  'repeat', 'until', 'endrepeat', 'iterloop', 'enditerloop', 'switch', 'case', 'default', 'endcase', 'endswitch',
  'begin', 'end', 'return', 'break', 'continue', 'new', 'delete', 'cast', 'this', 'super', 'null', 'true', 'false',
  'array', 'procref',
]);

// Built-in value types (lower case). Their methods come from the catalog.
export const BUILTIN_TYPES = new Set(['void', 'int', 'real', 'bool', 'string', 'bitset', 'vec3', 'vec2', 'color', 'point', 'rect', 'char', 'Quat']);

const OPS = [
  '<<=', '>>=', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '<<', '>>',
  '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '$', '(', ')', '[', ']', '{', '}', ',', ';', '.', ':',
];

const isIdStart = (c: string) => /[A-Za-z_]/.test(c);
const isId = (c: string) => /[A-Za-z0-9_]/.test(c);

export function lex(src: string): { tokens: Token[]; errors: LexError[]; comments: { start: number; end: number }[] } {
  const tokens: Token[] = [];
  const errors: LexError[] = [];
  const comments: { start: number; end: number }[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n' || c === '\f' || c === '\v' || c === ' ' || c === '﻿') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') {
      const s = i; while (i < n && src[i] !== '\n') i++; comments.push({ start: s, end: i }); continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const s = i; const e = src.indexOf('*/', i + 2);
      if (e < 0) { errors.push({ start: s, end: n, message: 'Unterminated comment' }); i = n; }
      else i = e + 2;
      comments.push({ start: s, end: i }); continue;
    }
    if (isIdStart(c)) {
      const s = i; while (i < n && isId(src[i])) i++;
      const t = src.slice(s, i);
      tokens.push({ kind: KEYWORDS.has(t) ? 'kw' : 'ident', text: t, start: s, end: i });
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? '') && !prevIsValue(tokens))) {
      const rest = src.slice(i, i + 64);
      let m = /^0[xX][0-9a-fA-F]+(?![A-Za-z0-9_])/.exec(rest);
      if (m) { push('int', m[0]); continue; }
      m = /^[0-9][0-9a-fA-F]*[hH](?![A-Za-z0-9_])/.exec(rest);
      if (m) { push('bits', m[0]); continue; }
      m = /^[01]+b(?![A-Za-z0-9_])/.exec(rest) || /^[0-9]+d(?![A-Za-z0-9_])/.exec(rest);
      if (m) { push('bits', m[0]); continue; }
      m = /^([0-9]*\.[0-9]*([eE][-+]?[0-9]+)?[fF]?|[0-9]+[eE][-+]?[0-9]+[fF]?|[0-9]+[fF])(?![A-Za-z0-9_])/.exec(rest);
      if (m && m[0] !== '.') { push('real', m[0]); continue; }
      m = /^[0-9]+/.exec(rest)!;
      push('int', m[0]);
      if (i < n && isIdStart(src[i])) {
        const s = i; while (i < n && isId(src[i])) i++;
        errors.push({ start: s - m[0].length, end: i, message: `Invalid number literal '${src.slice(s - m[0].length, i)}'` });
      }
      continue;
    }
    if (c === '"' || c === "'") {
      const q = c; const s = i; i++;
      while (i < n && src[i] !== q && src[i] !== '\n') { if (src[i] === '\\') i++; i++; }
      if (i >= n || src[i] !== q) { errors.push({ start: s, end: i, message: 'Unterminated string' }); }
      else i++;
      tokens.push({ kind: q === '"' ? 'string' : 'char', text: src.slice(s, i), start: s, end: i });
      continue;
    }
    let op = '';
    for (const o of OPS) if (src.startsWith(o, i)) { op = o; break; }
    if (op) { tokens.push({ kind: 'op', text: op, start: i, end: i + op.length }); i += op.length; continue; }
    errors.push({ start: i, end: i + 1, message: `Unexpected character '${c}'` });
    i++;
  }
  tokens.push({ kind: 'eof', text: '', start: n, end: n });
  return { tokens, errors, comments };

  function push(kind: TokKind, text: string) { tokens.push({ kind, text, start: i, end: i + text.length }); i += text.length; }
}

function prevIsValue(tokens: Token[]): boolean {
  const t = tokens[tokens.length - 1];
  if (!t) return false;
  return t.kind === 'ident' || t.kind === 'int' || t.kind === 'real' || (t.kind === 'op' && (t.text === ')' || t.text === ']' || t.text === '^'));
}

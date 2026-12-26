// Source fixes: remove unused local variables, format (indentation and spaces).
import { ClassDecl, Expr, ProcDecl, Stmt, VarDecl } from './ast';
import { BaseProcInfo, CheckResult } from './analyzer';
import { lex, Token } from './lexer';
import { parse } from './parser';

export interface Edit { start: number; end: number; text: string; }

export function applyEdits(text: string, edits: Edit[]): string {
  const es = [...edits].sort((a, b) => b.start - a.start);
  let out = text;
  for (const e of es) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

// ------------------------------------------------------------ unused variables
function hasSideEffects(e: Expr | undefined, ignoreCalls = false): boolean {
  if (!e) return false;
  const h = (x: Expr | undefined) => hasSideEffects(x, ignoreCalls);
  switch (e.kind) {
    case 'call': return !ignoreCalls || h(e.callee) || e.args.some(h);
    case 'new': case 'assign': return true;
    case 'unary': return e.op === '++' || e.op === '--' || h(e.arg);
    case 'postfix': return true;
    case 'member': return h(e.obj);
    case 'index': return h(e.obj) || h(e.index);
    case 'deref': case 'addr': return h(e.obj);
    case 'binary': return h(e.left) || h(e.right);
    case 'cast': return h(e.arg);
    case 'paren': return h(e.inner);
    case 'vector': return e.items.some(h);
    default: return false;
  }
}
const unparen = (e: Expr): Expr => e.kind === 'paren' ? unparen(e.inner) : e;

// the statement, with the line it stands on when nothing else is on that line
function stmtRange(text: string, start: number, end: number): { start: number; end: number } {
  const ls = text.lastIndexOf('\n', start - 1) + 1;
  let le = text.indexOf('\n', end); if (le < 0) le = text.length;
  if (text.slice(ls, start).trim() === '' && text.slice(end, le).trim() === '') return { start: ls, end: Math.min(text.length, le + 1) };
  let e = end; while (e < le && (text[e] === ' ' || text[e] === '\t')) e++;
  return { start, end: e };
}
// the indentation + text that replaces a whole statement
function replaceStmt(text: string, start: number, end: number, repl: string): Edit {
  return { start, end, text: repl };
}

interface WriteSite { stmt: Stmt & { kind: 'expr' }; value?: Expr; }

// every expression of a statement (not of nested statements), with its parent
function stmtExprs(s: Stmt): (Expr | undefined)[] {
  switch (s.kind) {
    case 'local': return s.decls.map(d => d.init);
    case 'expr': return [s.expr];
    case 'if': return s.branches.map(b => b.cond);
    case 'for': return [s.init, s.cond, s.iter];
    case 'while': case 'repeat': return [s.cond];
    case 'iterloop': return [s.list, s.index];
    case 'switch': return [s.expr, ...s.cases.flatMap(c => c.values ?? [])];
    case 'return': return [s.value];
    case 'delete': return [s.expr];
    default: return [];
  }
}
function walkExpr(e: Expr | undefined, parent: Expr | Stmt, cb: (e: Expr, parent: Expr | Stmt) => void): void {
  if (!e) return;
  cb(e, parent);
  const w = (x: Expr | undefined) => walkExpr(x, e, cb);
  switch (e.kind) {
    case 'member': w(e.obj); break;
    case 'call': w(e.callee); e.args.forEach(w); break;
    case 'index': w(e.obj); w(e.index); break;
    case 'deref': case 'addr': w(e.obj); break;
    case 'unary': case 'postfix': w(e.arg); break;
    case 'binary': w(e.left); w(e.right); break;
    case 'assign': w(e.target); w(e.value); break;
    case 'cast': w(e.arg); break;
    case 'new': e.args?.forEach(w); break;
    case 'paren': w(e.inner); break;
    case 'vector': e.items.forEach(w); break;
  }
}
// an expression that can stand in place of a name without parentheses
const isPrimary = (e: Expr) => ['call', 'member', 'name', 'index', 'paren', 'deref', 'this', 'lit', 'null', 'vector'].includes(e.kind);
// an assignment used as a value ('return iLevel=x;'): the assignment, and whether its value needs parentheses
interface InnerWrite { assign: Expr & { kind: 'assign' }; paren: boolean; }

export interface UnusedResult { edits: Edit[]; removed: string[]; kept: { name: string; reason: string }[]; }

/**
 * Edits that remove unused local variables: the declaration and every statement that only assigns to them.
 * A right-hand side with a call (or another side effect) stays as a statement of its own.
 * @param only offset of one variable's name (quick fix for one variable); undefined = all of the file
 */
// what a side-effect value turns into when its variable goes: a statement of its own, or nothing to do (undefined)
function asStatement(text: string, e: Expr, calls: 'keep' | 'remove'): string | null | undefined {
  if (!hasSideEffects(e)) return null;                      // drop it
  if (calls === 'remove' && !hasSideEffects(e, true)) return null;   // only calls: dropped too in this mode
  const u = unparen(e);
  if (u.kind === 'call' || u.kind === 'assign' || ((u.kind === 'unary' || u.kind === 'postfix') && (u.op === '++' || u.op === '--'))) {
    if (calls === 'remove' && u.kind === 'call') return null;
    return text.slice(u.start, u.end);
  }
  return undefined;                                          // e.g. 'new', or a call inside a comparison: leave the variable
}

export function unusedVariableEdits(text: string, classes: ClassDecl[], res: CheckResult, only?: number, calls: 'keep' | 'remove' = 'keep'): UnusedResult {
  const out: UnusedResult = { edits: [], removed: [], kept: [] };
  // statements that declare locals, and statements that only write a name
  const localOf = new Map<VarDecl, Stmt & { kind: 'local' }>();
  const writes = new Map<number, WriteSite>();   // name start -> statement
  const inner = new Map<number, InnerWrite>();   // name start -> assignment inside an expression
  const nextOf = new Map<Stmt, Stmt | undefined>();   // statement -> the next one in the same block
  const walk = (ss: Stmt[] | undefined) => {
    (ss ?? []).forEach((s, i) => {
      nextOf.set(s, ss![i + 1]);
      for (const e of stmtExprs(s)) walkExpr(e, s, (x, parent) => {
        if (x.kind !== 'assign' || parent === s && (s.kind === 'expr' || s.kind === 'for' || s.kind === 'iterloop')) return;
        const t = unparen(x.target);
        if (t.kind === 'name') inner.set(t.start, { assign: x, paren: !('kind' in parent && (parent.kind === 'return' || parent.kind === 'paren' || parent.kind === 'expr' || parent.kind === 'call' && parent.callee !== x)) });
      });
      switch (s.kind) {
        case 'local': for (const d of s.decls) localOf.set(d, s); break;
        case 'expr': {
          const e = unparen(s.expr);
          if (e.kind === 'assign') { const t = unparen(e.target); if (t.kind === 'name') writes.set(t.start, { stmt: s, value: e.value }); }
          else if ((e.kind === 'unary' || e.kind === 'postfix') && (e.op === '++' || e.op === '--')) { const t = unparen(e.arg); if (t.kind === 'name') writes.set(t.start, { stmt: s }); }
          break;
        }
        case 'if': for (const b of s.branches) walk(b.body); walk(s.elseBody); break;
        case 'for': case 'while': case 'repeat': case 'iterloop': case 'block': walk(s.body); break;
        case 'switch': for (const c of s.cases) walk(c.body); break;
      }
    });
  };
  const walkClass = (c: ClassDecl) => { for (const m of c.members) if (m.kind === 'proc') walk(m.body); else if (m.kind === 'class') walkClass(m); };
  for (const c of classes) walkClass(c);

  const unusedAt = new Set(res.diags.filter(d => d.code === 'unused' && /^Variable '/.test(d.message)).map(d => d.start));
  const nullOnlyAt = new Set(res.diags.filter(d => d.code === 'unused' && /only compared with null/.test(d.message)).map(d => d.start));
  const used = new Set<number>();   // statements already edited
  for (const [decl, st] of localOf) {
    if (!unusedAt.has(decl.nameRange.start)) continue;
    if (only !== undefined && decl.nameRange.start !== only) continue;
    const occ = res.refs.filter(r => r.def.kind === 'local' && r.def.decl === decl && r.start !== decl.nameRange.start);
    const line = (o: number) => text.slice(0, o).split('\n').length;
    if (nullOnlyAt.has(decl.nameRange.start)) {
      // 'var ^CX px=Get(); if(px==null)then ...' -> 'if(Get()==null)then ...', only when the check directly follows
      const nx = nextOf.get(st);
      const init = decl.init ? unparen(decl.init) : undefined;
      let why = '';
      if (st.decls.length !== 1) why = 'it is declared together with other variables';
      else if (!init) why = 'it has no initial value';
      else if (init.kind === 'new') why = 'its initial value creates an object';
      else if (occ.length !== 1) why = 'it is checked more than once or assigned again; use the value or remove the checks by hand';
      else if (!nx || nx.kind !== 'if' || !(occ[0].start >= nx.branches[0].cond.start && occ[0].end <= nx.branches[0].cond.end)) why = 'the null check is not the statement right after the declaration';
      if (why) { out.kept.push({ name: decl.name, reason: why }); continue; }
      if (used.has(st.start) || used.has(nx!.start)) { out.kept.push({ name: decl.name, reason: 'shares a statement with another removed variable; run again' }); continue; }
      const v = text.slice(decl.init!.start, decl.init!.end);
      out.edits.push({ ...stmtRange(text, st.start, st.end), text: '' }, { start: occ[0].start, end: occ[0].end, text: isPrimary(init!) ? v : '(' + v + ')' });
      used.add(st.start); used.add(nx!.start);
      out.removed.push(decl.name);
      continue;
    }
    const sites: WriteSite[] = [];
    const innerSites: InnerWrite[] = [];
    let reason = '';
    for (const r of occ) {
      const w = writes.get(r.start); if (w) { sites.push(w); continue; }
      const iw = inner.get(r.start);
      if (iw && iw.assign.op === '=') { innerSites.push(iw); continue; }
      reason = iw ? `'${iw.assign.op}' at line ${line(r.start)} also reads it` : `it is written at line ${line(r.start)} in a way that can't be removed safely (e.g. passed to a ref parameter)`;
      break;
    }
    if (reason) { out.kept.push({ name: decl.name, reason }); continue; }
    if (sites.some(w => used.has(w.stmt.start)) || used.has(st.start)) { out.kept.push({ name: decl.name, reason: 'shares a statement with another removed variable; run again' }); continue; }
    const edits: Edit[] = [];
    // declaration
    const idx = st.decls.indexOf(decl);
    const initSt = decl.init ? asStatement(text, decl.init, calls) : null;
    if (initSt === undefined) { out.kept.push({ name: decl.name, reason: 'its initial value creates an object or has a call inside an expression' }); continue; }
    const keepInit = initSt ?? '';
    if (st.decls.length === 1) {
      if (keepInit) edits.push(replaceStmt(text, st.start, st.end, keepInit + ';'));
      else { const r = stmtRange(text, st.start, st.end); edits.push({ ...r, text: '' }); }
    } else {
      if (keepInit) { out.kept.push({ name: decl.name, reason: 'its initial value has a side effect inside a declaration of several variables' }); continue; }
      if (idx < st.decls.length - 1) edits.push({ start: decl.nameRange.start, end: st.decls[idx + 1].nameRange.start, text: '' });
      else edits.push({ start: st.decls[idx - 1].end, end: decl.end, text: '' });
    }
    // assignments
    let bad = false;
    for (const w of sites) {
      const v = w.value ? asStatement(text, w.value, calls) : null;
      if (v === undefined) { bad = true; break; }
      if (v) edits.push(replaceStmt(text, w.stmt.start, w.stmt.end, v + ';'));
      else { const r = stmtRange(text, w.stmt.start, w.stmt.end); edits.push({ ...r, text: '' }); }
    }
    if (bad) { out.kept.push({ name: decl.name, reason: 'a value assigned to it creates an object or has a call inside an expression' }); continue; }
    // 'return iLevel=x;' -> 'return x;' (an assignment's value is the assigned value)
    for (const iw of innerSites) {
      const v = text.slice(iw.assign.value.start, iw.assign.value.end);
      edits.push({ start: iw.assign.start, end: iw.assign.end, text: iw.paren && !isPrimary(unparen(iw.assign.value)) ? '(' + v + ')' : v });
    }
    used.add(st.start); for (const w of sites) used.add(w.stmt.start);
    out.edits.push(...edits);
    out.removed.push(decl.name);
  }
  // drop overlapping edits (keep the first)
  out.edits.sort((a, b) => a.start - b.start);
  const clean: Edit[] = [];
  for (const e of out.edits) if (!clean.length || clean[clean.length - 1].end <= e.start) clean.push(e);
  out.edits = clean;
  return out;
}

/** map edits made on text1 (= apply(text0, base)) back to text0; edits that touch changed text are dropped */
export function mapBack(base: Edit[], later: Edit[]): Edit[] {
  const bs = [...base].sort((a, b) => a.start - b.start);
  const out: Edit[] = [];
  for (const e of later) {
    let shift = 0; let ok = true;
    let s0 = -1, e0 = -1;
    for (const b of bs) {
      const bStart1 = b.start + shift, bEnd1 = b.start + shift + b.text.length;
      if (e.end <= bStart1) break;
      if (e.start < bEnd1 && e.end > bStart1) { ok = false; break; }
      if (e.start >= bEnd1) shift += b.text.length - (b.end - b.start);
    }
    if (!ok) continue;
    s0 = e.start - shift; e0 = e.end - shift;
    out.push({ start: s0, end: e0, text: e.text });
  }
  return out;
}

// ------------------------------------------------------------ formatting

export interface FormatOptions { indent: string; innerSpaces: 'keep' | 'collapse'; tabSize?: number; alignMembers?: boolean; operatorSpaces?: boolean; keywordSpaces?: 'around' | 'outside' | 'off'; commaSpaces?: boolean; iterloopSpace?: boolean; statementSpaces?: boolean; commentCode?: boolean; }
export interface FormatResult { edits: Edit[]; skipped?: string; }

const CLOSE_OF: Record<string, string[]> = Object.assign(Object.create(null), {
  endclass: ['class'], endproc: ['proc'], endconstructor: ['constructor'], enddestructor: ['destructor'],
  endif: ['then', 'else'], else: ['then'], elseif: ['then'],
  endfor: ['do:for'], endwhile: ['do:while'], enditerloop: ['do:iterloop'], endcase: ['do:case'],
  endswitch: ['switch'], until: ['repeat'], end: ['begin'],
});
const CONT_END = new Set(['&&', '||', '+', '-', '*', '/', '%', '|', '&', '=', '==', '!=', '<', '>', '<=', '>=', ',', '+=', '-=', '*=', '/=', '|=', '&=', '<<', '>>', '.']);

// the binary / assignment operator tokens of a file, found through the syntax tree (so unary '-', '++', '^', '&',
// 'cast<...>' and type arguments are never touched); a space is inserted only where the operator touches its neighbour
function operatorSpaceEdits(text: string, toks: Token[]): Edit[] {
  const ast = parse(text);
  const out: Edit[] = [];
  const done = new Set<number>();
  // index of the first token at or after an offset
  const at = (off: number) => { let lo = 0, hi = toks.length; while (lo < hi) { const m = (lo + hi) >> 1; if (toks[m].start < off) lo = m + 1; else hi = m; } return lo; };
  const op = (from: number, to: number, opText: string) => {
    for (let k = at(from); k < toks.length && toks[k].end <= to; k++) {
      const t = toks[k];
      if (t.kind !== 'op' || t.text !== opText) continue;
      const prev = toks[k - 1], next = toks[k + 1];
      if (prev && prev.end === t.start && !done.has(t.start)) { done.add(t.start); out.push({ start: t.start, end: t.start, text: ' ' }); }
      if (next && next.start === t.end && !done.has(t.end)) { done.add(t.end); out.push({ start: t.end, end: t.end, text: ' ' }); }
      return;
    }
  };
  const ex = (e: Expr | undefined) => walkExpr(e, e as Expr, x => {
    if (x.kind === 'binary') op(x.left.end, x.right.start, x.op);
    else if (x.kind === 'assign') op(x.target.end, x.value.start, x.op);
  });
  const decl = (d: VarDecl) => { if (d.init) op(d.nameRange.end, d.init.start, '='); ex(d.init); };   // 'var vec3 v(1.0,2.0,3.0)' has no '='
  const stmts = (ss: Stmt[]) => ss.forEach(s => {
    if (s.kind === 'local') s.decls.forEach(decl); else stmtExprs(s).forEach(ex);
    switch (s.kind) {
      case 'if': s.branches.forEach(b => stmts(b.body)); if (s.elseBody) stmts(s.elseBody); break;
      case 'for': case 'while': case 'repeat': case 'iterloop': case 'block': stmts(s.body); break;
      case 'switch': s.cases.forEach(c => stmts(c.body)); break;
    }
  });
  const cls = (c: ClassDecl) => c.members.forEach(m => { if (m.kind === 'var') decl(m); else if (m.kind === 'proc') stmts(m.body); else cls(m); });
  ast.classes.forEach(cls);
  return out;
}

// spaces that depend only on the tokens (also used for commented-out code):
// - a block keyword and its parentheses: 'if(x)then' -> 'if (x) then', 'for(i = 0)cond(i < n)iter(i++)do' ->
//   'for (i = 0) cond (i < n) iter (i++) do' ('outside': only between ')' and the keyword after it)
// - commaSpaces: a space after ',' in parameter and argument lists ('F(a,b)' -> 'F(a, b)') and between the names of a
//   declaration ('var int i,iC = 0;' -> 'var int i, iC = 0;') and in a vector or colour '{1,2,3}' / '{{r,g,b,a}}'; a
//   vector or colour that is the first or last argument of a call gets a space to the parenthesis next to it
//   ('F( {{0, 255, 0, 255}} )', 'F(a, true, {{0, 255, 0, 255}} )', 'new CDropButton( {0, 0}, "File")'); not in '[...]'
// - statementSpaces: a space between two statements on one line ('var CGuid xGuid;xGuid.Generate();')
// Only where the next token follows directly (same line, no space). 'have': offsets that already get a space.
export function tokenSpaceEdits(toks: Token[], o: FormatOptions, have: Set<number> = new Set()): Edit[] {
  const edits: Edit[] = [];
  const add = (at: number) => { if (!have.has(at)) { have.add(at); edits.push({ start: at, end: at, text: ' ' }); } };
  const kwMode = o.keywordSpaces ?? 'around';
  if (kwMode !== 'off') {
    const OPEN = new Set(['if', 'elseif', 'while', 'for', 'cond', 'iter', 'until', 'switch', 'case', 'return']);
    if (o.iterloopSpace !== false) OPEN.add('iterloop');   // 'iterloop(xList, i) do' -> 'iterloop (xList, i) do' (MIRAGE master has none)
    const AFTER = new Set(['then', 'do', 'cond', 'iter']);
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      if (t.kind !== 'kw') continue;
      const prev = toks[k - 1], next = toks[k + 1];
      if (kwMode === 'around' && OPEN.has(t.text) && next && next.text === '(' && next.start === t.end) add(t.end);
      if (AFTER.has(t.text) && prev && prev.text === ')' && prev.end === t.start) add(t.start);
    }
  }
  if (o.commaSpaces === true) {
    // bracket stack; for '(' also whether it is an argument list (after a name, ')' or ']')
    const stack: { ch: string; call: boolean }[] = [];
    let varStmt = false;   // inside 'var ...;' / 'const ...;' at bracket depth 0
    for (let k = 0; k < toks.length; k++) {
      const t = toks[k];
      const top = stack[stack.length - 1];
      // 'procref<bool,int>': the type's own commas are left as they are (they are part of the aligned type column)
      if (t.text === '<' && toks[k - 1]?.kind === 'kw' && toks[k - 1].text === 'procref') { stack.push({ ch: '<', call: false }); continue; }
      if (top?.ch === '<' && (t.text === '>' || t.text === '>>')) { stack.pop(); if (t.text === '>>' && stack[stack.length - 1]?.ch === '<') stack.pop(); continue; }
      if (t.text === '(' || t.text === '[' || t.text === '{') {
        const prev = toks[k - 1];
        stack.push({ ch: t.text, call: t.text === '(' && !!prev && (prev.kind === 'ident' || prev.text === ')' || prev.text === ']') });
      } else if (t.text === ')' || t.text === ']' || t.text === '}') {
        const open = stack.pop();
        // a '{...}' / '{{...}}' literal as the last argument: 'F(a, {0,0})' -> 'F(a, {0, 0} )'
        if (t.text === ')' && open?.call && toks[k - 1]?.text === '}' && toks[k - 1].end === t.start) add(t.start);
      }
      else if (!stack.length && t.kind === 'kw' && (t.text === 'var' || t.text === 'const')) varStmt = true;
      else if (t.text === ';' || (t.kind === 'kw' && ['then', 'do', 'else', 'endif', 'endproc', 'proc'].includes(t.text))) { if (!stack.length) varStmt = false; }
      else if (t.text === ',' && (top?.ch === '(' || top?.ch === '{' || (!stack.length && varStmt))) {
        const next = toks[k + 1];
        if (next && next.start === t.end) add(t.end);
      }
      // a '{...}' / '{{...}}' literal as the first argument: 'F({{0,255,0,255}})' -> 'F( {{0, 255, 0, 255}} )'
      if (t.text === '(' && stack[stack.length - 1]?.call && toks[k + 1]?.text === '{' && toks[k + 1].start === t.end) add(t.end);
    }
  }
  if (o.statementSpaces !== false) {
    for (let k = 0; k + 1 < toks.length; k++) {
      const t = toks[k], next = toks[k + 1];
      if (t.text === ';' && next.start === t.end && next.kind !== 'eof' && next.text !== ';' && next.text !== ')') add(t.end);
    }
  }
  return edits;
}

// '//' comments that hold code (commented-out statements): the content, its file offset, and the code tokens of it
const CODE_START = new Set(['var', 'const', 'if', 'elseif', 'else', 'for', 'while', 'return', 'iterloop', 'switch', 'case', 'break', 'continue', 'endif', 'endfor', 'endwhile', 'enditerloop', 'endswitch', 'endcase', 'proc', 'export', 'static', 'delete', 'repeat', 'until', 'begin', 'end', 'constructor', 'destructor', 'endproc']);
const CODE_END = new Set(['then', 'do', 'else', 'endif', 'endfor', 'endwhile', 'enditerloop', 'endproc', 'endcase', 'endswitch', 'endclass', 'endconstructor', 'enddestructor', 'endrepeat']);
const DECL_START = new Set(['var', 'const', 'export', 'static', 'proc', 'constructor', 'destructor', 'new', 'class']);
const KW_BEFORE_IDENT = new Set(['return', 'new', 'delete', 'case', 'var', 'const', 'proc', 'export', 'static', 'class', 'inherit', 'array', 'procref', 'ref', 'begin', 'end', 'then', 'do', 'else', 'repeat', 'super', 'this']);
export interface CommentCode { start: number; content: string; toks: Token[] }
// '//L ' (old log markers), '//' repeated ('//\t\t//KLog...') and leading blanks before commented-out code: skipped
function skipCommentMarks(text: string, i: number, end: number): number {
  for (;;) {
    let j = i; while (j < end && (text[j] === ' ' || text[j] === '\t')) j++;
    if (text.startsWith('//', j) && j + 2 <= end) { j += 2; while (j < end && text[j] === '/') j++; i = j; continue; }
    if (text[j] === 'L' && j + 1 < end && (text[j + 1] === ' ' || text[j + 1] === '\t' || text[j + 1] === '/')) { i = j + 1; continue; }
    // '??' and 'REMOVE ' markers of old code ('??LinkGfx("");', 'REMOVE CMainController.Get()...;')
    if (text.startsWith('??', j)) { i = j + 2; continue; }
    if (text.startsWith('REMOVE', j) && (text[j + 6] === ' ' || text[j + 6] === '\t')) { i = j + 6; continue; }
    return i;
  }
}
// prose has words next to each other; code only in declarations ('var CFourCC xF', 'proc void F', 'new CX')
function codeTokensOk(toks: Token[]): boolean {
  let stmtStart = 0;
  for (let k = 1; k < toks.length; k++) {
    const t = toks[k], p = toks[k - 1];
    if (p.text === ';') stmtStart = k;
    if (t.kind !== 'ident') continue;
    const st = toks[stmtStart];
    if (p.kind === 'ident') { if (!(st && st.kind === 'kw' && DECL_START.has(st.text))) return false; }   // 'var CFourCC xF'
    else if (p.kind === 'kw') { if (!KW_BEFORE_IDENT.has(p.text)) return false; }                      // 'return x', not 'if possible'
  }
  return true;
}
// one line of a comment, if it holds code
function commentLineCode(text: string, cs: number, ce: number): CommentCode | undefined {
  cs = skipCommentMarks(text, cs, ce);
  let content = text.slice(cs, ce).replace(/\r$/, '');
  let lx = lex(content);
  if (lx.errors.length) {
    // a note that doesn't lex ('...; RT#15528 init error'): the code before it, up to its last ';'
    const errAt = Math.min(...lx.errors.map(e => e.start));
    const semi = content.lastIndexOf(';', errAt);
    if (semi < 0) return undefined;
    content = content.slice(0, semi + 1);
    lx = lex(content);
    if (lx.errors.length) return undefined;
  }
  // a '//' note after the code: only the part before it ('/* */' inside the code stays: 'a + b/*+2.0f*/;')
  const note = lx.comments.find(cm => content.startsWith('//', cm.start));
  if (note) content = content.slice(0, note.start);
  let toks = lx.tokens.filter(t => t.kind !== 'eof' && t.end <= content.length);
  if (toks.length < 2) return undefined;
  const first = toks[0];
  const isEnd = (t: Token) => t.text === ';' || (t.kind === 'kw' && CODE_END.has(t.text));
  if (!(isEnd(toks[toks.length - 1]) || (first.kind === 'kw' && CODE_START.has(first.text)))) {
    // code with a note after its last ';' ('m_pxQuery = new CTrapQuery(this); RT#15528 init error', 'x.AddItem("A"); TODO'):
    // the code part only, if the rest starts with words (two names in a row, or one word alone)
    let semi = -1; for (let k = toks.length - 1; k >= 0; k--) if (toks[k].text === ';') { semi = k; break; }
    const rest = semi >= 0 ? toks.slice(semi + 1) : [];
    const prose = rest.length > 0 && (rest[0].kind === 'ident' || rest[0].kind === 'kw') && ((rest.length === 1 && rest[0].kind === 'ident') || rest[1]?.kind === 'ident' || rest[1]?.text === '#');
    if (semi < 1 || !prose) return undefined;
    toks = toks.slice(0, semi + 1);
    content = content.slice(0, toks[semi].end);
  }
  if (!codeTokensOk(toks)) return undefined;
  return { start: cs, content, toks };
}
export function commentCodes(text: string, comments: { start: number; end: number }[]): CommentCode[] {
  const out: CommentCode[] = [];
  for (const c of comments) {
    if (text.startsWith('//', c.start)) {
      let cs = c.start + 2; while (cs < c.end && text[cs] === '/') cs++;
      const cc = commentLineCode(text, cs, c.end); if (cc) out.push(cc);
      // commented-out code inside the comment after a first part ('//\telse//if(a==b)then'): that part too
      const from = cc ? cc.start + cc.content.length : skipCommentMarks(text, cs, c.end);
      const inner = lex(text.slice(from, c.end)).comments.find(cm => text.startsWith('//', from + cm.start));
      if (inner) { const cc2 = commentLineCode(text, from + inner.start + 2, c.end); if (cc2) out.push(cc2); }
    } else if (text.startsWith('/*', c.start)) {
      // block comment: every line on its own ('/*' and '*/' lines, and statements over several lines, are left alone)
      const inEnd = text.startsWith('*/', c.end - 2) ? c.end - 2 : c.end;
      let ls = c.start + 2;
      while (ls < inEnd) {
        let le = text.indexOf('\n', ls); if (le < 0 || le > inEnd) le = inEnd;
        const cc = commentLineCode(text, ls, le); if (cc) out.push(cc);
        ls = le + 1;
      }
    }
  }
  return out;
}

// the comment code as statements of a procedure, if it parses that way (alone, or as the head of an open block)
const WRAP_PRE = 'class CCommentCode__ proc void Code__() ';
function parseCommentCode(content: string): { text: string; off: number; ast: ReturnType<typeof parse> } | undefined {
  const variants: [string, string][] = [['', ''], ['', ' endif;'], ['', ' endfor;'], ['', ' endwhile;'], ['', ' enditerloop;'], ['if (true) then ', ' endif;'], ['if (true) then ', ''], ['', ' endswitch;']];
  for (const [pre, post] of variants) {
    const text = WRAP_PRE + pre + content + post + ' endproc; endclass;';
    const ast = parse(text);
    if (!ast.errors.length) return { text, off: WRAP_PRE.length + pre.length, ast };
  }
  return undefined;
}
// edits of a wrapped comment, moved back into the file (only edits inside the comment's content)
function mapCommentEdits(cc: CommentCode, off: number, edits: Edit[]): Edit[] {
  const out: Edit[] = [];
  for (const e of edits) if (e.start >= off && e.end <= off + cc.content.length) out.push({ start: e.start - off + cc.start, end: e.end - off + cc.start, text: e.text });
  return out;
}

/** Spacing rules (operators, block keywords, commas, statements) for commented-out code in '//' comments. */
export function commentCodeFormatEdits(text: string, comments: { start: number; end: number }[], o: FormatOptions): Edit[] {
  const out: Edit[] = [];
  for (const cc of commentCodes(text, comments)) {
    const edits: Edit[] = [];
    if (o.operatorSpaces !== false) {
      const w = parseCommentCode(cc.content);
      if (w) edits.push(...mapCommentEdits(cc, w.off, operatorSpaceEdits(w.text, lex(w.text).tokens.filter(t => t.kind !== 'eof'))));
      else edits.push(...operatorSpaceTokens(cc.toks).map(e => ({ start: e.start + cc.start, end: e.end + cc.start, text: e.text })));
    }
    const have = new Set(edits.map(e => e.start));
    for (const e of tokenSpaceEdits(cc.toks, o, new Set([...have].map(x => x - cc.start)))) out.push({ start: e.start + cc.start, end: e.end + cc.start, text: e.text });
    out.push(...edits);
  }
  return out;
}
// operator spaces by tokens only (comment code that does not parse): operators that are always binary, and '+ - * / % < >
// | &' between two operands ('a-1', not 'x = -1', 'cast<CObj>(p)' or 'array ^CObj')
const BIN_ALWAYS = new Set(['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '|=', '&=', '=', '<<']);
const BIN_MAYBE = new Set(['+', '-', '*', '/', '%', '<', '>', '|', '&']);
function operatorSpaceTokens(toks: Token[]): Edit[] {
  const out: Edit[] = []; const done = new Set<number>();
  const opEnd = (t?: Token) => !!t && (t.kind === 'ident' || (t.kind === 'int' || t.kind === 'real' || t.kind === 'bits') || t.kind === 'string' || t.kind === 'char' || t.text === ')' || t.text === ']' || (t.kind === 'kw' && ['true', 'false', 'null', 'this'].includes(t.text)));
  const opStart = (t?: Token) => !!t && (t.kind === 'ident' || (t.kind === 'int' || t.kind === 'real' || t.kind === 'bits') || t.kind === 'string' || t.kind === 'char' || t.text === '(' || t.text === '!' || (t.kind === 'kw' && ['true', 'false', 'null', 'this', 'new', 'cast', 'super'].includes(t.text)));
  let angle = 0;   // inside cast<...> / procref<...>
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], prev = toks[k - 1], next = toks[k + 1];
    if (t.kind !== 'op') continue;
    if (t.text === '<' && prev && prev.kind === 'kw' && (prev.text === 'cast' || prev.text === 'procref')) { angle++; continue; }
    if (angle && t.text === '>') { angle--; continue; }
    if (angle) continue;
    const bin = BIN_ALWAYS.has(t.text) || (BIN_MAYBE.has(t.text) && opEnd(prev) && opStart(next));
    if (!bin) continue;
    if (prev && prev.end === t.start && !done.has(t.start)) { done.add(t.start); out.push({ start: t.start, end: t.start, text: ' ' }); }
    if (next && next.start === t.end && !done.has(t.end)) { done.add(t.end); out.push({ start: t.end, end: t.end, text: ' ' }); }
  }
  return out;
}

/** Re-indents a file by its block structure and removes trailing spaces. Never changes a token. */
export function formatEdits(text: string, o: FormatOptions): FormatResult {
  const { tokens, errors, comments } = lex(text);
  if (errors.length) return { edits: [], skipped: 'the file has lexer errors (e.g. an unterminated string or comment)' };
  const toks = tokens.filter(t => t.kind !== 'eof');
  // line starts
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  // first token / first comment on each line, and whether a line starts inside a block comment
  const inComment = (off: number) => comments.some(c => c.start < off && off < c.end && text.slice(c.start, c.start + 2) === '/*');
  // walk tokens and compute the block depth before each token
  const depthBefore = new Map<number, number>();   // token index -> depth for a line starting with it
  const parenBefore = new Map<number, number>();
  const classLevel = new Set<number>();               // token index: directly inside a class (member declarations)
  const stack: string[] = [];
  let paren = 0; let pendingDo = 'for'; let bad = -1; let cur = 0;
  const close = (kw: string) => {
    const want = CLOSE_OF[kw];
    if (!want) return;
    if (stack.length && want.includes(stack[stack.length - 1])) { stack.pop(); return; }
    // endswitch also ends a case without endcase
    if (kw === 'endswitch' && stack[stack.length - 1] === 'do:case' && stack[stack.length - 2] === 'switch') { stack.pop(); stack.pop(); return; }
    if (bad < 0) bad = cur;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]; cur = t.start;
    let d = stack.length;
    if (t.kind === 'kw') {
      if (CLOSE_OF[t.text]) d = Math.max(0, d - 1);
      if (t.text === 'endswitch' && stack[stack.length - 1] === 'do:case') d = Math.max(0, stack.length - 2);
      if (t.text === 'case' && stack[stack.length - 1] === 'do:case') d = stack.length - 1;   // case without endcase before it
    }
    depthBefore.set(i, d); parenBefore.set(i, paren);
    if (stack[stack.length - 1] === 'class') classLevel.add(i);
    if (t.kind === 'op') { if (t.text === '(' || t.text === '[') paren++; else if ((t.text === ')' || t.text === ']') && paren > 0) paren--; continue; }
    if (t.kind !== 'kw') continue;
    const prev = toks[i - 1];
    switch (t.text) {
      case 'for': case 'while': case 'iterloop': case 'case': pendingDo = t.text;
        if (t.text === 'case' && stack[stack.length - 1] === 'do:case') stack.pop();
        break;
      case 'do': stack.push('do:' + pendingDo); break;
      case 'then': stack.push('then'); break;
      case 'else': close('else'); stack.push('else'); break;
      case 'elseif': close('elseif'); break;
      case 'repeat': case 'switch': case 'begin': case 'class': stack.push(t.text); break;
      case 'proc': stack.push('proc'); break;
      case 'constructor': case 'destructor': if (!prev || prev.text !== '.') stack.push(t.text); break;
      default: if (CLOSE_OF[t.text]) close(t.text);
    }
  }
  if (bad >= 0 || stack.length) {
    const at = bad >= 0 ? bad : text.length;
    const line = text.slice(0, at).split('\n').length;
    return { edits: [], skipped: bad >= 0 ? `the block keywords don't match at line ${line} (e.g. a missing endif), so nothing was changed` : `a block is not closed at the end of the file (open: ${stack.join(', ')}), so nothing was changed` };
  }

  const edits: Edit[] = [];
  // a member declaration line: [export|static] var|const TYPE NAME ... -> index of NAME (or -1)
  const declName = (i: number, le: number): number => {
    let k = i;
    while (k < toks.length && toks[k].kind === 'kw' && (toks[k].text === 'export' || toks[k].text === 'static')) k++;
    if (k >= toks.length || toks[k].kind !== 'kw' || (toks[k].text !== 'var' && toks[k].text !== 'const')) return -1;
    k++;
    if (toks[k] && toks[k].text === 'var') k++;
    while (toks[k] && (toks[k].text === '^' || toks[k].text === 'array')) k++;
    if (!toks[k] || !(toks[k].kind === 'ident' || (toks[k].kind === 'kw' && toks[k].text === 'procref'))) return -1;
    k++;
    while (toks[k] && toks[k].text === '.' && toks[k + 1] && toks[k + 1].kind === 'ident') k += 2;
    if (toks[k] && toks[k].text === '<') { let dd = 0; for (; k < toks.length; k++) { if (toks[k].text === '<') dd++; else if (toks[k].text === '>') { dd--; if (dd === 0) { k++; break; } } else if (toks[k].text === '>>') { dd -= 2; if (dd <= 0) { k++; break; } } } }
    if (!toks[k] || toks[k].kind !== 'ident' || toks[k].start >= le) return -1;
    for (let j = i; j < k; j++) if (!/^[ \t]*$/.test(text.slice(toks[j].end, toks[j + 1].start))) return -1;   // no comment / line break inside
    return k;
  };
  const decls: { li: number; indent: string; first: number; nameIdx: number; group: number }[] = [];
  let groupNo = 0;
  let ti = 0;                       // first token at or after the current line
  let stmtFirstWs: string | null = null, stmtFirstNew = '';
  let lastCodeTok: Token | undefined;
  for (let li = 0; li < lineStarts.length; li++) {
    const ls = lineStarts[li];
    let le = li + 1 < lineStarts.length ? lineStarts[li + 1] - 1 : text.length;   // at '\n' or end
    if (le > ls && text[le - 1] === '\r') le--;
    const line = text.slice(ls, le);
    while (ti < toks.length && toks[ti].start < ls) ti++;
    if (inComment(ls)) continue;      // inside a /* */ comment: unchanged
    const wsLen = line.length - line.replace(/^[ \t]+/, '').length;
    const body = line.slice(wsLen);
    // trailing spaces
    const trail = body.length - body.replace(/[ \t]+$/, '').length;
    if (trail && body.trim()) edits.push({ start: le - trail, end: le, text: '' });
    if (!body.trim()) { if (line.length) edits.push({ start: ls, end: le, text: '' }); continue; }
    const first = ti < toks.length && toks[ti].start < le ? ti : -1;
    let want: string;
    if (first >= 0 && toks[first].start === ls + wsLen) {
      const cont = (parenBefore.get(first) ?? 0) > 0 || (lastCodeTok && CONT_END.has(lastCodeTok.text) && lastCodeTok.kind === 'op');
      const base = o.indent.repeat(depthBefore.get(first) ?? 0);
      if (cont && stmtFirstWs !== null) {
        const old = line.slice(0, wsLen);
        want = toks[first].text === ')' && old === stmtFirstWs ? stmtFirstNew        // ')then' under its 'if('
          : old.startsWith(stmtFirstWs) && old.length > stmtFirstWs.length ? stmtFirstNew + old.slice(stmtFirstWs.length) : base + o.indent;
      } else { want = base; stmtFirstWs = line.slice(0, wsLen); stmtFirstNew = base; }
    } else {
      // a line that starts with a comment (often commented-out code at column 0): indentation unchanged
      want = line.slice(0, wsLen);
    }
    if (line.slice(0, wsLen) !== want) edits.push({ start: ls, end: ls + wsLen, text: want });
    // member declaration (aligned below)
    const nameIdx = first >= 0 && toks[first].start === ls + wsLen && o.alignMembers !== false && classLevel.has(first) ? declName(first, le) : -1;
    if (nameIdx >= 0) {
      const g = decls.length && decls[decls.length - 1].li === li - 1 && decls[decls.length - 1].indent === want ? decls[decls.length - 1].group : ++groupNo;
      decls.push({ li, indent: want, first, nameIdx, group: g });
    }
    // inner spaces
    if (o.innerSpaces === 'collapse') {
      for (let k = first >= 0 ? (nameIdx >= 0 ? nameIdx : first) : toks.length; k + 1 < toks.length && toks[k + 1].start < le; k++) {
        const a = toks[k].end, b = toks[k + 1].start;
        if (b - a > 1 && /^[ \t]+$/.test(text.slice(a, b))) edits.push({ start: a, end: b, text: ' ' });
        else if (b - a === 1 && text[a] === '\t') edits.push({ start: a, end: b, text: ' ' });
      }
    }
    // last code token on this line
    for (let k = ti; k < toks.length && toks[k].start < le; k++) lastCodeTok = toks[k];
  }
  // align the names of member declarations that follow each other (same indentation), like a table
  const ts = Math.max(1, o.tabSize ?? 4);
  const useTabs = o.indent === '\t';
  const width = (str: string) => { let c = 0; for (const ch of str) c = ch === '\t' ? (Math.floor(c / ts) + 1) * ts : c + 1; return c; };
  for (let gi = 0; gi < decls.length;) {
    let gj = gi; while (gj < decls.length && decls[gj].group === decls[gi].group) gj++;
    const grp = decls.slice(gi, gj); gi = gj;
    // prefix = tokens before the name, joined with single spaces
    const pre = grp.map(d => text.slice(toks[d.first].start, toks[d.nameIdx - 1].end).replace(/[ \t]+/g, ' '));
    const startCol = width(grp[0].indent);
    const maxEnd = Math.max(...pre.map(p => startCol + p.length));
    const target = useTabs ? (Math.floor(maxEnd / ts) + 1) * ts : maxEnd + 1;
    grp.forEach((d, n) => {
      for (let j = d.first; j < d.nameIdx - 1; j++) {
        const a = toks[j].end, b = toks[j + 1].start;
        if (b > a && text.slice(a, b) !== ' ') edits.push({ start: a, end: b, text: ' ' });
      }
      const a = toks[d.nameIdx - 1].end, b = toks[d.nameIdx].start;
      const col = startCol + pre[n].length;
      let gap: string;
      if (useTabs) { const firstStop = (Math.floor(col / ts) + 1) * ts; gap = '\t'.repeat(1 + Math.max(0, (target - firstStop) / ts)); }
      else gap = ' '.repeat(target - col);
      if (text.slice(a, b) !== gap) edits.push({ start: a, end: b, text: gap });
    });
  }
  // a space before and after binary and assignment operators ('a=b+1' -> 'a = b + 1'), where there is none
  if (o.operatorSpaces !== false) edits.push(...operatorSpaceEdits(text, toks));
  edits.push(...tokenSpaceEdits(toks, o, new Set(edits.filter(e => e.start === e.end).map(e => e.start))));
  // commented-out code gets the same spacing rules
  if (o.commentCode !== false) edits.push(...commentCodeFormatEdits(text, comments, o));
  // safety: the tokens must be the same afterwards
  const after = applyEdits(text, edits);
  const t2 = lex(after).tokens;
  if (t2.length !== tokens.length || t2.some((t, i) => t.text !== tokens[i].text || t.kind !== tokens[i].kind)) return { edits: [], skipped: 'internal check failed (tokens would change)' };
  return { edits: edits.sort((a, b) => a.start - b.start) };
}

// ------------------------------------------------------------ simplify (part of Format, changes tokens)

export interface SimplifyOptions {
  returnParens: boolean;   // 'return (true);' -> 'return true;'
  boolCompares: boolean;   // 'x == true' -> 'x', 'x == false' / 'x != true' -> '!x', 'x != false' -> 'x'
  emptyStrings: boolean;   // 's == ""' -> 's.IsEmpty()', 's != ""' -> '!s.IsEmpty()', 's = "";' -> 's.Empty();'
  defaultInits?: boolean;  // 'var int i = 0;' -> 'var int i;' (string "", int 0, real 0.0, bool false, vectors, ^T null, CFourCC "")
  constructorDefaults?: boolean;  // constructor: leading 'm_iX = 0;' for own members of those types removed (also 'm_aiX = 0;' for arrays)
  emptyStringsInComments?: boolean;  // the empty-string rewrite also in commented-out code (types guessed, see commentEmptyEdits)
  stringFunctions?: Set<string>;     // names of functions that return string (Program.stringFunctionNames), for comments
  emptyConstructors?: boolean;       // derived class: an empty 'constructor()' (the only one) and an empty destructor removed
  baseInfo?: (c: ClassDecl) => BaseProcInfo | undefined;   // Program.baseProcInfo; without it nothing is removed
  commentCode?: boolean;             // returnParens / boolCompares / defaultInits also in commented-out code ('//' lines)
}

// commented-out code: 's == ""' -> 's.IsEmpty()', 's != ""' -> '!s.IsEmpty()', 's = "";' -> 's.Empty();'. There are no types in
// a comment, so the other side counts as a string when it is a simple chain (names, '.', '^', calls, indexes) that ends in
// - a call of a function that returns string everywhere (p_xFns), or
// - a name with a string prefix (sName, m_sName, p_sPath, p_rsText, po_sOut, ms_sX) or an indexed string array (asList[i]).
const STRING_NAME = /^(m_|ms_|p_|po_)?r?s[A-Z0-9_]/;
const STRING_ARRAY = /^(m_|ms_|p_|po_)?r?as[A-Z0-9_]/;
const IDENT_CH = /[A-Za-z0-9_]/;
export function commentEmptyEdits(text: string, comments: { start: number; end: number }[], p_xFns: Set<string>): Edit[] {
  const edits: Edit[] = [];
  // start of the chain that ends at 'end' (exclusive), or -1
  const chainStart = (s: string, end: number, lo: number): number => {
    let i = end; let need = true;   // need: an identifier or ')' / ']' must come next (going left)
    while (i > lo) {
      const c = s[i - 1];
      if (c === ')' || c === ']') {
        const open = c === ')' ? '(' : '['; let depth = 0; let j = i - 1;
        for (; j >= lo; j--) {
          const d = s[j];
          if (d === '"') { j = s.lastIndexOf('"', j - 1); if (j < lo) return -1; continue; }
          if (d === c) depth++;
          else if (d === open && --depth === 0) break;
        }
        if (j < lo) return -1;
        i = j; need = true;
        if (c === ')') { if (i <= lo || !IDENT_CH.test(s[i - 1])) return -1; }   // a call needs a name: '(x)' is no chain
        continue;
      }
      if (IDENT_CH.test(c)) {
        let j = i; while (j > lo && IDENT_CH.test(s[j - 1])) j--;
        if (!/[A-Za-z_]/.test(s[j])) return -1;
        i = j; need = false;
        if (i > lo && (s[i - 1] === '.' || s[i - 1] === '^')) { i--; need = true; if (i > lo && s[i - 1] === '^') i--; continue; }
        break;
      }
      if (c === '^') { i--; need = true; continue; }
      break;
    }
    if (need || i >= end) return -1;
    if (i > lo && (IDENT_CH.test(s[i - 1]) || s[i - 1] === '.')) return -1;
    return i;
  };
  // end of the chain that starts at 'start' (an identifier), or -1
  const chainEnd = (s: string, start: number, hi: number): number => {
    let i = start;
    const ident = () => { if (i >= hi || !/[A-Za-z_]/.test(s[i])) return false; while (i < hi && IDENT_CH.test(s[i])) i++; return true; };
    const group = (open: string, close: string) => { let depth = 0; for (; i < hi; i++) { const d = s[i]; if (d === '"') { const q = s.indexOf('"', i + 1); if (q < 0 || q >= hi) return false; i = q; continue; } if (d === open) depth++; else if (d === close && --depth === 0) { i++; return true; } } return false; };
    if (!ident()) return -1;
    for (;;) {
      if (s[i] === '(') { if (!group('(', ')')) return -1; continue; }
      if (s[i] === '[') { if (!group('[', ']')) return -1; continue; }
      if (s[i] === '^' && s[i + 1] === '.') { i += 2; if (!ident()) return -1; continue; }
      if (s[i] === '^') { i++; continue; }
      if (s[i] === '.' && /[A-Za-z_]/.test(s[i + 1] ?? '')) { i++; ident(); continue; }
      break;
    }
    return i;
  };
  // the last part of a chain decides: a call's function name, an indexed array's name, or the name itself
  const isStringChain = (ch: string): boolean => {
    if (ch.endsWith(')')) {
      let depth = 0, k = ch.length - 1;
      for (; k >= 0; k--) { if (ch[k] === ')') depth++; else if (ch[k] === '(' && --depth === 0) break; }
      const name = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(ch.slice(0, k));
      return !!name && p_xFns.has(name[1]);
    }
    if (ch.endsWith(']')) { const k = ch.indexOf('['); const name = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(ch.slice(0, k)); return !!name && STRING_ARRAY.test(name[1]); }
    const m = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(ch); return !!m && STRING_NAME.test(m[1]);
  };
  for (const c of comments) {
    const s = text.slice(0, c.end);   // offsets stay the file's
    // 'X == ""', 'X != ""'
    const re1 = /(==|!=)[ \t]*""(?!")/g; re1.lastIndex = c.start;
    let m: RegExpExecArray | null;
    while ((m = re1.exec(s)) && m.index < c.end) {
      let e = m.index; while (e > c.start && (s[e - 1] === ' ' || s[e - 1] === '\t')) e--;
      const b = chainStart(s, e, c.start); if (b < 0) continue;
      const ch = s.slice(b, e); if (!isStringChain(ch)) continue;
      if (b > c.start && s[b - 1] === '!' ) continue;
      edits.push({ start: b, end: m.index + m[0].length, text: (m[1] === '!=' ? '!' : '') + ch + '.IsEmpty()' });
    }
    // '"" == X', '"" != X'
    const re2 = /(?<!")""[ \t]*(==|!=)[ \t]*/g; re2.lastIndex = c.start;
    while ((m = re2.exec(s)) && m.index < c.end) {
      const from = m.index + m[0].length;
      const e = chainEnd(s, from, c.end); if (e < 0) continue;
      const ch = s.slice(from, e); if (!isStringChain(ch)) continue;
      edits.push({ start: m.index, end: e, text: (m[1] === '!=' ? '!' : '') + ch + '.IsEmpty()' });
    }
    // 'X = "";' (an assignment statement)
    const re3 = /(?<![=!<>+\-*\/|&])=[ \t]*""[ \t]*;/g; re3.lastIndex = c.start;
    while ((m = re3.exec(s)) && m.index < c.end) {
      let e = m.index; while (e > c.start && (s[e - 1] === ' ' || s[e - 1] === '\t')) e--;
      const b = chainStart(s, e, c.start); if (b < 0) continue;
      const ch = s.slice(b, e); if (!isStringChain(ch)) continue;
      const before = s.slice(c.start, b);
      if (/\bvar\s[^;]*$/.test(before) || /\bconst\s[^;]*$/.test(before) || /[,(]\s*$/.test(before)) continue;   // declarations, arguments
      edits.push({ start: b, end: m.index + m[0].length, text: ch + '.Empty();' });
    }
  }
  // overlapping matches (one inside another): keep the first
  edits.sort((a, b) => a.start - b.start);
  return edits.filter((e, i) => i === 0 || e.start >= edits[i - 1].end);
}

// the default value a local / member of type t gets when it is declared (prim types without '^' / 'array' only).
// string "", int 0, real 0.0, bool false, bitset 0, vec2/vec3/vec4 all 0, point {0,0}, rect {0,0,0,0}, color {{0,0,0,255}}
// (vec3 and bitset: original scripts add to / or into undeclared values; the others: the engine values the modders printed)
const DEFAULT_TYPES = new Set(['string', 'int', 'real', 'bool', 'bitset', 'vec2', 'vec3', 'vec4', 'point', 'rect', 'color']);
const VECTOR_SIZE: Record<string, number> = { vec2: 2, vec3: 3, vec4: 4, point: 2, rect: 4 };
const isZeroNum = (e: Expr): boolean => { const u = unparen(e); return u.kind === 'lit' && (u.litType === 'int' || u.litType === 'real') && /^0*\.?0*f?$/i.test(u.text) && /0/.test(u.text); };
export function isDefaultValue(t: { name: string; isArray: boolean; ptr: number } | undefined, e: Expr | undefined): boolean {
  if (!t || !e) return false;
  const u = unparen(e);
  // '^T' (also '^array T'): a declaration makes a null pointer (PWClient VM op 0x6f / native factory +0x10)
  if (t.ptr > 0 && t.name !== 'procref') return u.kind === 'null';
  if (t.isArray) return false;
  // CFourCC: the default constructor stores 0 (PWClient 0x7756a5), AsString of 0 is "" (0x442e70)
  if (t.name === 'CFourCC') return u.kind === 'lit' && u.litType === 'string' && u.text === '""';
  if (!DEFAULT_TYPES.has(t.name)) return false;
  if (u.kind === 'vector') {
    if (t.name === 'color') return u.isColor && u.items.length === 4 && u.items.slice(0, 3).every(isZeroNum) && (() => { const a = unparen(u.items[3]); return a.kind === 'lit' && a.litType === 'int' && /^0*255$/.test(a.text); })();
    return !u.isColor && VECTOR_SIZE[t.name] === u.items.length && u.items.every(isZeroNum);
  }
  if (u.kind !== 'lit') return false;
  switch (t.name) {
    case 'bitset': return u.litType === 'bitset' && /^0+[a-z]?$/i.test(u.text);
    case 'string': return u.litType === 'string' && u.text === '""';
    case 'int': return u.litType === 'int' && /^0+$/.test(u.text);
    case 'real': return (u.litType === 'real' || u.litType === 'int') && /^0*\.?0*f?$/i.test(u.text) && /0/.test(u.text);
    case 'bool': return u.litType === 'bool' && u.text === 'false';
  }
  return false;
}

// a literal, a vector / colour literal, null or a negative number ('m_iOwner = -1;')
const isLiteralValue = (e: Expr): boolean => { const u = unparen(e); return ['lit', 'vector', 'null'].includes(u.kind) || (u.kind === 'unary' && u.op === '-' && unparen(u.arg).kind === 'lit'); };
// the direct child expressions of an expression
function childExprs(e: Expr): Expr[] {
  switch (e.kind) {
    case 'member': return [e.obj];
    case 'call': return [e.callee, ...e.args];
    case 'index': return [e.obj, e.index];
    case 'deref': case 'addr': return [e.obj];
    case 'unary': case 'postfix': return [e.arg];
    case 'binary': return [e.left, e.right];
    case 'assign': return [e.target, e.value];
    case 'cast': return [e.arg];
    case 'new': return e.args ?? [];
    case 'paren': return [e.inner];
    case 'vector': return e.items;
    default: return [];
  }
}
// a receiver that a method call can follow without parentheses ('s', 'm_s', 'p^.s', 'a[i]', 'Get()')
const isChain = (e: Expr): boolean => ['name', 'member', 'call', 'index', 'this'].includes(e.kind) || (e.kind === 'deref' && isChain(e.obj));

// constructor: the leading statements that assign a literal to a member are its "init block"; those that give an own
// (non-static) member of this class its default value can go (also 'm_aiX = 0;' for an array: arrays start empty, VM op 0x70)
function ctorDefaultStmts(c: ClassDecl, p: ProcDecl): Stmt[] {
  const own = new Map<string, VarDecl>();
  for (const m of c.members) if (m.kind === 'var' && !m.mods.isStatic && !m.isConst) own.set(m.name, m);
  const block: { s: Stmt; name: string; value: Expr }[] = [];
  for (const s of p.body) {
    if (s.kind !== 'expr' || s.expr.kind !== 'assign' || s.expr.op !== '=' || s.expr.target.kind !== 'name' || !isLiteralValue(s.expr.value)) break;
    block.push({ s, name: s.expr.target.name, value: s.expr.value });
  }
  const count = new Map<string, number>();
  block.forEach(b => count.set(b.name, (count.get(b.name) ?? 0) + 1));
  const out: Stmt[] = [];
  for (const b of block) {
    const v = own.get(b.name);
    const u = unparen(b.value);
    const arrayReset = !!v && v.type.isArray && v.type.ptr === 0 && u.kind === 'lit' && u.litType === 'int' && /^0+$/.test(u.text);
    if (!v || v.init || count.get(b.name)! > 1 || !(arrayReset || isDefaultValue(v.type, b.value))) continue;
    out.push(b.s);
  }
  return out;
}
// a constructor / destructor of a base class that does something (statements left after the default removal above)
function procHasContent(c: ClassDecl, kind: 'constructor' | 'destructor', defaults: boolean): boolean {
  for (const m of c.members) {
    if (m.kind !== 'proc' || m.procKind !== kind || !m.body.length) continue;
    if (kind === 'constructor' && defaults && ctorDefaultStmts(c, m).length === m.body.length) continue;
    return true;
  }
  return false;
}

/**
 * Edits that simplify expressions: 'return (x)', comparisons with true / false, comparisons and assignments with "" (strings only,
 * the analyzer gives the places in res.emptyStr). Nested cases are rewritten in one go ('(s == "") == false' -> '!s.IsEmpty()').
 */
export function simplifyEdits(text: string, classes: ClassDecl[], res: CheckResult | undefined, o: SimplifyOptions): Edit[] {
  const empty = new Set((res?.emptyStr ?? []).map(r => r.start + ':' + r.end));
  const src = (e: Expr) => text.slice(e.start, e.end);
  const boolLit = (e: Expr): string | undefined => { const u = unparen(e); return u.kind === 'lit' && u.litType === 'bool' ? u.text : undefined; };
  // 'x == true' and friends: the other operand and whether it is negated
  const boolCmp = (e: Expr): { x: Expr; neg: boolean } | undefined => {
    if (!o.boolCompares || e.kind !== 'binary' || (e.op !== '==' && e.op !== '!=')) return undefined;
    const lb = boolLit(e.left), rb = boolLit(e.right);
    if ((lb === undefined) === (rb === undefined)) return undefined;
    return { x: lb === undefined ? e.left : e.right, neg: (e.op === '==') === ((lb ?? rb) === 'false') };
  };
  // the new text of e, or undefined if nothing in it changes
  const rw = (e: Expr): string | undefined => {
    const bc = boolCmp(e);
    if (bc) return bc.neg ? not(bc.x) : out(bc.x);
    if (e.kind === 'binary' && (e.op === '==' || e.op === '!=') && o.emptyStrings && empty.has(e.start + ':' + e.end)) {
      const ul = unparen(e.left);
      const x = ul.kind === 'lit' && ul.litType === 'string' ? unparen(e.right) : ul;
      if (isChain(x)) return (e.op === '!=' ? '!' : '') + out(x) + '.IsEmpty()';
    }
    if (e.kind === 'unary' && e.op === '!') {
      const ibc = boolCmp(unparen(e.arg));      // '!(x == false)' -> 'x'
      if (ibc) return ibc.neg ? prim(ibc.x) : not(ibc.x);
    }
    return splice(e);
  };
  // e with the rewrites of its children
  const splice = (e: Expr): string | undefined => {
    let changed = false; let s = ''; let pos = e.start;
    for (const k of childExprs(e)) {
      const r = rw(k);
      if (r === undefined) continue;
      changed = true; s += text.slice(pos, k.start) + r; pos = k.end;
    }
    return changed ? s + text.slice(pos, e.end) : undefined;
  };
  const out = (e: Expr) => rw(e) ?? src(e);
  // e as an operand of a unary operator
  const prim = (e: Expr) => isPrimary(e) || (e.kind === 'unary' && e.op === '!') ? out(e) : '(' + out(e) + ')';
  const not = (x: Expr): string => {
    const u = unparen(x);
    if (u.kind === 'unary' && u.op === '!') return prim(u.arg);       // '!a == false' -> 'a'
    return '!' + prim(x);
  };
  const edits: Edit[] = [];
  const root = (e: Expr | undefined) => { if (!e) return; const r = rw(e); if (r !== undefined && r !== src(e)) edits.push({ start: e.start, end: e.end, text: r }); };
  const stmt = (s: Stmt) => {
    if (s.kind === 'local' && o.defaultInits) {
      // the declaration already gives the default value ('var string s = "";' -> 'var string s;'). Also inside loops:
      // the compiler emits the "create local" instruction (VM op 0x6e / 0x6f / 0x70) where the declaration is and
      // releases the block's locals at its end (op 0x72), so every pass starts with a fresh default value.
      for (const d of s.decls) if (d.init && isDefaultValue(d.type, d.init)) edits.push({ start: d.nameRange.end, end: d.init.end, text: '' });
    }
    if (s.kind === 'return' && s.value && o.returnParens && s.value.kind === 'paren') {
      const inner = unparen(s.value);
      const t = out(inner);
      const sp = /\s/.test(text[s.value.start - 1] ?? ' ') ? '' : ' ';
      edits.push({ start: s.value.start, end: s.value.end, text: sp + t });
    } else if (s.kind === 'expr' && o.emptyStrings && s.expr.kind === 'assign' && empty.has(s.expr.start + ':' + s.expr.end) && isChain(s.expr.target)) {
      edits.push({ start: s.expr.start, end: s.expr.end, text: out(s.expr.target) + '.Empty()' });
    } else if (s.kind === 'local') s.decls.forEach(d => root(d.init));
    else stmtExprs(s).forEach(root);
    switch (s.kind) {
      case 'if': s.branches.forEach(b => b.body.forEach(stmt)); s.elseBody?.forEach(stmt); break;
      case 'for': case 'while': case 'repeat': case 'iterloop': s.body.forEach(stmt); break;
      case 'block': s.body.forEach(stmt); break;
      case 'switch': s.cases.forEach(c => c.body.forEach(stmt)); break;
    }
  };
  // constructor: the leading statements that assign a literal to a member are its "init block"; those that give an own
  // (non-static) member of this class its default value are removed (the statement with its line, if alone on it)
  const ctorDefaults = (c: ClassDecl, p: ProcDecl) => {
    for (const st of ctorDefaultStmts(c, p)) {
      // the statement's line, if it holds only this statement (no comment, no other code)
      const ls = text.lastIndexOf('\n', st.start - 1) + 1;
      let le = text.indexOf('\n', st.end); if (le < 0) le = text.length;
      const before = text.slice(ls, st.start), after = text.slice(st.end, le);
      if (/^[ \t]*$/.test(before) && /^[ \t]*;?[ \t]*\r?$/.test(after)) edits.push({ start: ls, end: Math.min(le + 1, text.length), text: '' });
    }
  };
  // a derived class needs no empty constructor / destructor: the engine runs the base class's ones anyway (no script
  // calls a base constructor itself). Only a parameterless constructor that is the class's only one, and only if the
  // procedure has no statement and no comment.
  const lexed = lex(text);
  const hasComment = (a: number, b: number) => lexed.comments.some(cm => cm.start >= a && cm.end <= b);
  const removeLines = (a: number, b: number) => {
    const ls = text.lastIndexOf('\n', a - 1) + 1;
    let le = text.indexOf('\n', b); if (le < 0) le = text.length;
    if (!/^[ \t]*((export|static)[ \t]+)*$/.test(text.slice(ls, a)) || !/^[ \t]*;?[ \t]*\r?$/.test(text.slice(b, le))) return;
    edits.push({ start: ls, end: Math.min(le + 1, text.length), text: '' });
  };
  // Kept: in a class whose direct base is an engine class, and when a script base class (or its bases) has a constructor /
  // destructor with statements (ParaworldFan, 26 Dec).
  const emptyProcs = (c: ClassDecl) => {
    if (!o.emptyConstructors || !c.base) return;
    const info = o.baseInfo?.(c);
    if (!info || info.nativeBase) return;
    const baseCtor = info.bases.some(b => procHasContent(b, 'constructor', !!o.constructorDefaults));
    const baseDtor = info.bases.some(b => procHasContent(b, 'destructor', false));
    const procs = c.members.filter((m): m is ProcDecl => m.kind === 'proc');
    const ctors = procs.filter(m => m.procKind === 'constructor');
    // empty, also when its only statements are default values that are removed in this run
    const empty = (m: ProcDecl) => !hasComment(m.start, m.end) && (!m.body.length || (m.procKind === 'constructor' && !!o.constructorDefaults && ctorDefaultStmts(c, m).length === m.body.length));
    if (!baseCtor && ctors.length === 1 && !ctors[0].params.length && empty(ctors[0])) removeLines(ctors[0].start, ctors[0].end);
    const dtors = procs.filter(m => m.procKind === 'destructor');
    if (!baseDtor && dtors.length === 1 && empty(dtors[0])) removeLines(dtors[0].start, dtors[0].end);
  };
  const cls = (c: ClassDecl) => {
    emptyProcs(c);
    c.members.forEach(m => {
      if (m.kind === 'var') root(m.init);
      else if (m.kind === 'proc') { if (o.constructorDefaults && m.procKind === 'constructor') ctorDefaults(c, m); m.body.forEach(stmt); }
      else cls(m);
    });
  };
  classes.forEach(cls);
  if (o.commentCode) {
    for (const cc of commentCodes(text, lexed.comments)) {
      const w = parseCommentCode(cc.content); if (!w) continue;
      const inner = simplifyEdits(w.text, w.ast.classes, undefined, { returnParens: o.returnParens, boolCompares: o.boolCompares, emptyStrings: false, defaultInits: o.defaultInits });
      edits.push(...mapCommentEdits(cc, w.off, inner));
    }
  }
  if (o.emptyStringsInComments && o.stringFunctions) edits.push(...commentEmptyEdits(text, lexed.comments, o.stringFunctions));
  edits.sort((a, b) => a.start - b.start);
  const clean: Edit[] = [];
  for (const e of edits) if (!clean.length || clean[clean.length - 1].end <= e.start) clean.push(e);
  return clean;
}

/** one edit that turns a into b (common start and end kept) */
export function diffEdit(a: string, b: string): Edit[] {
  if (a === b) return [];
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  return [{ start: p, end: a.length - q, text: b.slice(p, b.length - q) }];
}

/** What a variable of type t holds right after 'var T x;' (hover text), or undefined if unknown. */
export function defaultValueText(t: { name: string; isArray: boolean; ptr: number } | undefined): string | undefined {
  if (!t) return undefined;
  if (t.ptr > 0 && t.name !== 'procref') return '`null`';
  if (t.isArray) return 'an empty array (`NumEntries()` = 0)';
  switch (t.name) {
    case 'string': return '`""`';
    case 'int': return '`0`';
    case 'real': return '`0.0`';
    case 'bool': return '`false`';
    case 'bitset': return '`0d`';
    case 'vec2': return '`{0.0, 0.0}`';
    case 'vec3': return '`{0.0, 0.0, 0.0}`';
    case 'vec4': return '`{0.0, 0.0, 0.0, 0.0}`';
    case 'point': return '`{0, 0}`';
    case 'rect': return '`{0, 0, 0, 0}`';
    case 'color': return '`{{0, 0, 0, 255}}`';
    case 'CFourCC': return '`""` (code 0)';
    case 'procref': return undefined;
  }
  return `a new \`${t.name}\` made by its default constructor`;
}

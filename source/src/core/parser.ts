// Recursive-descent parser for USL with error recovery.
import { lex, Token } from './lexer';
import { ClassDecl, Expr, FileAst, Modifiers, Param, ProcDecl, Range, Stmt, TypeRef, VarDecl } from './ast';

class ParseError extends Error { constructor(public start: number, public end: number, msg: string) { super(msg); } }

const STMT_END_KW = new Set(['endif', 'elseif', 'else', 'endfor', 'endwhile', 'until', 'enditerloop', 'endcase', 'case', 'endswitch', 'end', 'endproc', 'endconstructor', 'enddestructor', 'endclass']);
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '<<=', '>>=']);
const BIN_PREC: Record<string, number> = {
  '||': 1, '&&': 2, '|': 3, '&': 4, '==': 5, '!=': 5, '<': 6, '<=': 6, '>': 6, '>=': 6, '<<': 7, '>>': 7,
  '+': 8, '-': 8, '*': 9, '/': 9, '%': 9, '$': 9,
};

export function parse(src: string): FileAst {
  const lx = lex(src);
  const p = new Parser(lx.tokens);
  const classes = p.parseFile();
  return { classes, errors: [...lx.errors, ...p.errors], warnings: p.warnings };
}

class Parser {
  pos = 0;
  errors: { start: number; end: number; message: string }[] = [];
  warnings: { start: number; end: number; message: string }[] = [];
  constructor(private t: Token[]) {}

  get cur(): Token { return this.t[this.pos]; }
  peek(k = 1): Token { return this.t[Math.min(this.pos + k, this.t.length - 1)]; }
  is(text: string): boolean { const c = this.cur; return (c.kind === 'op' || c.kind === 'kw') && c.text === text; }
  isKw(text: string): boolean { return this.cur.kind === 'kw' && this.cur.text === text; }
  next(): Token { const c = this.cur; if (c.kind !== 'eof') this.pos++; return c; }
  accept(text: string): Token | null { if (this.is(text)) return this.next(); return null; }
  expect(text: string, what?: string): Token {
    if (this.is(text)) return this.next();
    const c = this.cur;
    throw new ParseError(c.start, Math.max(c.end, c.start + 1), `Expected '${text}'${what ? ' ' + what : ''} but found ${desc(c)}`);
  }
  ident(what = 'a name'): Token {
    const c = this.cur;
    if (c.kind === 'ident') return this.next();
    throw new ParseError(c.start, Math.max(c.end, c.start + 1), `Expected ${what} but found ${desc(c)}`);
  }
  err(e: unknown) {
    if (e instanceof ParseError) {
      const last = this.errors[this.errors.length - 1];
      if (!last || last.start !== e.start) this.errors.push({ start: e.start, end: e.end, message: e.message });
    } else throw e;
  }

  // ---------- file / class ----------
  parseFile(): ClassDecl[] {
    const out: ClassDecl[] = [];
    while (this.cur.kind !== 'eof') {
      const start = this.pos;
      try {
        const mods = this.mods();
        if (this.isKw('class')) out.push(this.parseClass(mods));
        else throw new ParseError(this.cur.start, this.cur.end, `Expected 'class' but found ${desc(this.cur)}`);
      } catch (e) { this.err(e); this.syncTop(); }
      if (this.pos === start) this.next();
    }
    return out;
  }
  syncTop() { while (this.cur.kind !== 'eof' && !this.isKw('class')) this.next(); }

  mods(): Modifiers {
    const m: Modifiers = { isExport: false, isStatic: false };
    for (;;) {
      if (this.isKw('export')) { this.next(); m.isExport = true; }
      else if (this.isKw('static')) { this.next(); m.isStatic = true; }
      else return m;
    }
  }

  parseClass(mods: Modifiers, outer?: ClassDecl): ClassDecl {
    const kw = this.expect('class');
    const name = this.ident('a class name');
    const cls: ClassDecl = { kind: 'class', mods, name: name.text, nameRange: rng(name), members: [], start: kw.start, end: name.end, outer };
    if (this.accept('inherit')) cls.base = this.parseType();
    this.accept(';');
    while (!this.isKw('endclass') && this.cur.kind !== 'eof') {
      const before = this.pos;
      try { this.parseMember(cls); }
      catch (e) { this.err(e); this.syncMember(); }
      if (this.pos === before) this.next();
    }
    const end = this.cur;
    if (!this.accept('endclass')) this.errors.push({ start: kw.start, end: name.end, message: `Class '${name.text}' has no 'endclass'` });
    else this.semi();
    cls.end = this.t[this.pos - 1].end;
    void end;
    return cls;
  }

  syncMember() {
    // skip to the end of the broken member: ';' at depth 0 followed by a member keyword, or a member keyword itself
    while (this.cur.kind !== 'eof') {
      if (this.isMemberStart() || this.isKw('endclass')) return;
      if (this.isKw('endproc') || this.isKw('endconstructor') || this.isKw('enddestructor')) { this.next(); this.accept(';'); return; }
      this.next();
    }
  }
  isMemberStart(): boolean {
    const c = this.cur;
    return c.kind === 'kw' && ['export', 'static', 'var', 'const', 'proc', 'constructor', 'destructor', 'class'].includes(c.text);
  }

  semi() {
    if (this.is(':')) { const c = this.next(); this.warnings.push({ start: c.start, end: c.end, message: "':' used instead of ';'" }); return; }
    if (!this.accept(';')) {
      const prev = this.t[this.pos - 1];
      if (prev.kind === 'kw' && /^end/.test(prev.text)) this.warnings.push({ start: prev.start, end: prev.end, message: `Missing ';' after '${prev.text}'` });
      else this.errors.push({ start: prev.end, end: prev.end + 1, message: `Missing ';'` });
    }
  }

  parseMember(cls: ClassDecl) {
    const mods = this.mods();
    if (this.isKw('class')) { const c = this.parseClass(mods, cls); cls.members.push(c); return; }
    if (this.isKw('var') || this.isKw('const')) { for (const d of this.parseVarDecl(mods, true)) cls.members.push(d); return; }
    if (this.isKw('proc') || this.isKw('constructor') || this.isKw('destructor')) { const p = this.parseProc(mods); p.owner = cls; cls.members.push(p); return; }
    throw new ParseError(this.cur.start, this.cur.end, `Expected a member (var, const, proc, constructor, destructor, class) but found ${desc(this.cur)}`);
  }

  parseVarDecl(mods: Modifiers, isMember: boolean): VarDecl[] {
    const kw = this.next(); // var | const
    const isConst = kw.text === 'const';
    const type = this.parseType();
    const out: VarDecl[] = [];
    for (;;) {
      const name = this.ident('a variable name');
      const d: VarDecl = { kind: 'var', mods, isConst, type, name: name.text, nameRange: rng(name), isMember, start: kw.start, end: name.end };
      if (this.accept('=')) { d.init = this.parseExpr(); d.end = d.init.end; }
      else if (this.is('(')) { // constructor-style init: var vec3 v(0.0,0.0,0.0);
        const o = this.next(); const items: Expr[] = [];
        if (!this.is(')')) { for (;;) { items.push(this.parseExpr()); if (!this.accept(',')) break; } }
        const cl = this.expect(')');
        d.init = { kind: 'vector', items, isColor: false, start: o.start, end: cl.end }; d.end = cl.end;
      }
      out.push(d);
      if (!this.accept(',')) break;
    }
    this.semi();
    return out;
  }

  parseProc(mods: Modifiers): ProcDecl {
    const kw = this.next();
    const procKind = kw.text as 'proc' | 'constructor' | 'destructor';
    let returnsRef = false; let ret: TypeRef | null = null; let name: Token;
    if (procKind === 'proc') {
      if (this.accept('ref')) returnsRef = true;
      ret = this.parseType();
      name = this.ident('a procedure name');
    } else name = kw;
    this.expect('(');
    const params: Param[] = [];
    if (!this.is(')')) {
      for (;;) {
        const s = this.cur.start;
        const isRef = !!this.accept('ref');
        const type = this.parseType();
        const pn = this.ident('a parameter name');
        params.push({ kind: 'param', isRef, type, name: pn.text, nameRange: rng(pn), start: s, end: pn.end });
        if (!this.accept(',')) break;
      }
    }
    this.expect(')');
    const endKw = procKind === 'proc' ? 'endproc' : procKind === 'constructor' ? 'endconstructor' : 'enddestructor';
    const proc: ProcDecl = { kind: 'proc', mods, procKind, returnsRef, ret, name: procKind === 'proc' ? name.text : procKind, nameRange: rng(name), params, body: [], start: kw.start, end: name.end, endRange: rng(name) };
    proc.body = this.parseBlock([endKw]);
    const e = this.cur;
    if (this.accept(endKw)) { proc.endRange = rng(e); this.semi(); }
    else this.errors.push({ start: kw.start, end: name.end, message: `'${proc.name}' has no '${endKw}'` });
    proc.end = this.t[this.pos - 1].end;
    return proc;
  }

  parseType(): TypeRef {
    const s = this.cur.start;
    let isArray = false; let ptr = 0;
    let prefix = '';
    for (;;) { // '^', 'array' in any order: 'array ^CFoo', '^array string', '^array ^CFoo'
      if (this.accept('array')) { isArray = true; prefix += 'array '; }
      else if (this.accept('^')) { ptr++; prefix += '^'; }
      else break;
    }
    let nameTok: Token;
    if (this.isKw('procref')) nameTok = this.next();
    else nameTok = this.ident('a type');
    let name = nameTok.text; let nameEnd = nameTok.end;
    while (this.is('.') && this.peek().kind === 'ident') { this.next(); const n = this.next(); name += '.' + n.text; nameEnd = n.end; }
    const args: TypeRef[] = [];
    if (this.is('<')) {
      this.next();
      if (!this.isGt()) {
        for (;;) {
          if (this.accept('ref')) { /* procref<void, ref int> */ }
          args.push(this.parseType());
          if (!this.accept(',')) break;
        }
      }
      this.closeGt();
    }
    const t: TypeRef = { kind: 'type', isArray, ptr, prefix, name, args, nameRange: { start: nameTok.start, end: nameEnd }, start: s, end: this.t[this.pos - 1].end };
    if (isArray && this.isKw('array')) { /* nested arrays not used */ }
    return t;
  }
  isGt(): boolean { return this.cur.kind === 'op' && (this.cur.text === '>' || this.cur.text === '>>' || this.cur.text === '>=' || this.cur.text === '>>='); }
  closeGt() {
    const c = this.cur;
    if (c.kind === 'op' && c.text.startsWith('>')) {
      if (c.text === '>') { this.next(); return; }
      // split '>>', '>=', '>>=' into '>' + rest
      const rest = c.text.slice(1);
      this.t[this.pos] = { kind: 'op', text: rest, start: c.start + 1, end: c.end };
      return;
    }
    throw new ParseError(c.start, c.end, `Expected '>' but found ${desc(c)}`);
  }

  // ---------- statements ----------
  parseBlock(terminators: string[]): Stmt[] {
    const out: Stmt[] = [];
    while (this.cur.kind !== 'eof') {
      if (this.cur.kind === 'kw' && (terminators.includes(this.cur.text) || STMT_END_KW.has(this.cur.text))) break;
      if (this.isMemberStart() && !this.isKw('var') && !this.isKw('const') && !this.isKw('static')) break; // missing end keyword
      const before = this.pos;
      try { const s = this.parseStmt(); if (s) out.push(s); }
      catch (e) { this.err(e); this.syncStmt(); }
      if (this.pos === before) this.next();
    }
    return out;
  }
  syncStmt() {
    let depth = 0;
    while (this.cur.kind !== 'eof') {
      if (this.is('(')) depth++;
      else if (this.is(')')) depth = Math.max(0, depth - 1);
      else if (this.is(';') && depth === 0) { this.next(); return; }
      else if (this.cur.kind === 'kw' && (STMT_END_KW.has(this.cur.text) || ['if', 'for', 'while', 'return', 'var', 'repeat', 'switch', 'iterloop', 'begin'].includes(this.cur.text)) && depth === 0) return;
      this.next();
    }
  }

  parseStmt(): Stmt | null {
    const c = this.cur;
    if (c.kind === 'op' && c.text === ';') { this.next(); return { kind: 'empty', start: c.start, end: c.end }; }
    if (c.kind === 'op' && c.text === ':') { this.next(); this.warnings.push({ start: c.start, end: c.end, message: "Stray ':'" }); return { kind: 'empty', start: c.start, end: c.end }; }
    if (c.kind === 'kw') {
      switch (c.text) {
        case 'var': case 'const': {
          const decls = this.parseVarDecl({ isExport: false, isStatic: false }, false);
          return { kind: 'local', decls, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'static': {
          const mods = this.mods();
          const decls = this.parseVarDecl(mods, false);
          return { kind: 'local', decls, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'if': return this.parseIf();
        case 'for': {
          this.next(); this.expect('(');
          const init = this.is(')') ? undefined : this.parseExpr(); this.expect(')');
          this.expect('cond'); this.expect('(');
          const cond = this.is(')') ? undefined : this.parseExpr(); this.expect(')');
          this.expect('iter'); this.expect('(');
          const iter = this.is(')') ? undefined : this.parseExpr(); this.expect(')');
          this.expect('do'); if (this.is(':')) this.next(); /* 'do:' is accepted by the compiler */
          const body = this.parseBlock(['endfor']);
          this.endKw('endfor', c);
          return { kind: 'for', init, cond, iter, body, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'while': {
          this.next(); const cond = this.parenExpr(); this.expect('do'); if (this.is(':')) this.next(); /* 'do:' is accepted by the compiler */
          const body = this.parseBlock(['endwhile']); this.endKw('endwhile', c);
          return { kind: 'while', cond, body, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'repeat': {
          this.next(); const body = this.parseBlock(['until']);
          this.expect('until'); const cond = this.parenExpr(); this.endKw('endrepeat', c);
          return { kind: 'repeat', body, cond, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'iterloop': {
          this.next(); this.expect('('); const list = this.parseExpr(); this.expect(','); const index = this.parseExpr(); this.expect(')'); this.expect('do'); if (this.is(':')) this.next(); /* 'do:' is accepted by the compiler */
          const body = this.parseBlock(['enditerloop']); this.endKw('enditerloop', c);
          return { kind: 'iterloop', list, index, body, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'switch': {
          this.next(); const expr = this.parenExpr();
          const cases: { values: Expr[] | null; body: Stmt[]; range: Range }[] = [];
          while (this.isKw('case')) {
            const ck = this.next();
            let values: Expr[] | null;
            if (this.accept('default')) values = null;
            else { this.expect('('); values = [this.parseExpr()]; while (this.accept(',')) values.push(this.parseExpr()); this.expect(')'); }
            this.expect('do'); if (this.is(':')) this.next(); /* 'do:' is accepted by the compiler */
            const body = this.parseBlock(['endcase']);
            this.endKw('endcase', ck);
            cases.push({ values, body, range: { start: ck.start, end: this.t[this.pos - 1].end } });
          }
          this.endKw('endswitch', c);
          return { kind: 'switch', expr, cases, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'begin': {
          this.next(); const label = this.cur.kind === 'ident' ? this.next() : { ...c, text: '' }; this.semi();
          const body = this.parseBlock(['end']);
          if (this.accept('end')) {
            const l2 = this.cur;
            if (l2.kind === 'ident') { this.next(); if (label.text && l2.text !== label.text) this.errors.push({ start: l2.start, end: l2.end, message: `'end ${l2.text}' does not match 'begin ${label.text}'` }); }
            this.semi();
          } else this.errors.push({ start: c.start, end: label.end, message: `'begin ${label.text}' has no 'end ${label.text}'` });
          return { kind: 'block', label: label.text, body, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'return': {
          this.next(); let value: Expr | undefined;
          if (this.is('(') && this.peek().kind === 'op' && this.peek().text === ')') { this.next(); this.next(); }
          else if (!this.is(';')) value = this.parseExpr();
          this.semi(); return { kind: 'return', value, start: c.start, end: this.t[this.pos - 1].end };
        }
        case 'break': this.next(); this.semi(); return { kind: 'break', start: c.start, end: this.t[this.pos - 1].end };
        case 'continue': this.next(); this.semi(); return { kind: 'continue', start: c.start, end: this.t[this.pos - 1].end };
        case 'delete': { this.next(); const expr = this.parseExpr(); this.semi(); return { kind: 'delete', expr, start: c.start, end: this.t[this.pos - 1].end }; }
      }
    }
    const expr = this.parseExpr();
    this.semi();
    return { kind: 'expr', expr, start: c.start, end: this.t[this.pos - 1].end };
  }

  endKw(kw: string, open: Token) {
    if (this.accept(kw)) { this.semi(); return; }
    throw new ParseError(this.cur.start, this.cur.end, `Expected '${kw}' (for '${open.text}' at offset ${open.start}) but found ${desc(this.cur)}`);
  }

  parseIf(): Stmt {
    const c = this.next();
    const branches: { cond: Expr; body: Stmt[] }[] = [];
    const cond = this.parenExpr(); this.expect('then');
    branches.push({ cond, body: this.parseBlock(['elseif', 'else', 'endif']) });
    let elseBody: Stmt[] | undefined;
    for (;;) {
      if (this.accept('elseif')) { const ec = this.parenExpr(); this.expect('then'); branches.push({ cond: ec, body: this.parseBlock(['elseif', 'else', 'endif']) }); continue; }
      if (this.accept('else')) { elseBody = this.parseBlock(['endif']); }
      break;
    }
    this.endKw('endif', c);
    return { kind: 'if', branches, elseBody, start: c.start, end: this.t[this.pos - 1].end };
  }

  parenExpr(): Expr {
    this.expect('(');
    const e = this.parseExpr();
    this.expect(')');
    return e;
  }

  // ---------- expressions ----------
  parseExpr(): Expr { return this.parseAssign(); }

  parseAssign(): Expr {
    const left = this.parseBinary(1);
    const c = this.cur;
    if (c.kind === 'op' && ASSIGN_OPS.has(c.text)) {
      this.next();
      const value = this.parseAssign();
      return { kind: 'assign', op: c.text, target: left, value, start: left.start, end: value.end };
    }
    return left;
  }

  parseBinary(minPrec: number): Expr {
    let left = this.parseUnary();
    for (;;) {
      const c = this.cur;
      if (c.kind !== 'op') break;
      const prec = BIN_PREC[c.text];
      if (!prec || prec < minPrec) break;
      this.next();
      const right = this.parseBinary(prec + 1);
      left = { kind: 'binary', op: c.text, left, right, start: left.start, end: right.end };
    }
    return left;
  }

  parseUnary(): Expr {
    const c = this.cur;
    if (c.kind === 'op' && ['!', '-', '+', '~', '++', '--'].includes(c.text)) {
      this.next(); const arg = this.parseUnary();
      return { kind: 'unary', op: c.text, arg, start: c.start, end: arg.end };
    }
    if (c.kind === 'op' && c.text === '^') {
      this.next(); const arg = this.parseUnary();
      return { kind: 'addr', obj: arg, start: c.start, end: arg.end };
    }
    return this.parsePostfix(this.parsePrimary());
  }

  parsePostfix(e: Expr): Expr {
    for (;;) {
      const c = this.cur;
      if (c.kind !== 'op') return e;
      if (c.text === '.') {
        this.next();
        if (this.is('.')) { const d2 = this.next(); this.warnings.push({ start: c.start, end: d2.end, message: "Double '.'" }); }
        if (this.is('^')) { const d2 = this.next(); this.warnings.push({ start: c.start, end: d2.end, message: "'^' after '.'" }); }
        const n = this.cur;
        if (n.kind === 'ident') { this.next(); e = { kind: 'member', obj: e, name: n.text, nameRange: rng(n), start: e.start, end: n.end }; }
        else { this.errors.push({ start: n.start, end: n.end, message: `Expected a member name after '.' but found ${desc(n)}` }); e = { kind: 'member', obj: e, name: '', nameRange: { start: c.end, end: c.end }, start: e.start, end: c.end }; return e; }
        continue;
      }
      if (c.text === '(') {
        this.next(); const args: Expr[] = [];
        if (!this.is(')')) { for (;;) { args.push(this.parseExpr()); if (!this.accept(',')) break; } }
        const close = this.expect(')');
        e = { kind: 'call', callee: e, args, start: e.start, end: close.end };
        continue;
      }
      if (c.text === '[') {
        this.next(); const index = this.parseExpr(); const close = this.expect(']');
        e = { kind: 'index', obj: e, index, start: e.start, end: close.end };
        continue;
      }
      if (c.text === '^') {
        // postfix deref unless it's a prefix '^' of the next operand (never in valid code after a value)
        this.next(); e = { kind: 'deref', obj: e, start: e.start, end: c.end };
        continue;
      }
      if (c.text === '++' || c.text === '--') {
        this.next(); e = { kind: 'postfix', op: c.text, arg: e, start: e.start, end: c.end };
        continue;
      }
      return e;
    }
  }

  parsePrimary(): Expr {
    const c = this.cur;
    switch (c.kind) {
      case 'ident': this.next(); return { kind: 'name', name: c.text, start: c.start, end: c.end };
      case 'int': this.next(); return { kind: 'lit', litType: 'int', text: c.text, start: c.start, end: c.end };
      case 'real': this.next(); return { kind: 'lit', litType: 'real', text: c.text, start: c.start, end: c.end };
      case 'bits': this.next(); return { kind: 'lit', litType: 'bitset', text: c.text, start: c.start, end: c.end };
      case 'string': this.next(); return { kind: 'lit', litType: 'string', text: c.text, start: c.start, end: c.end };
      case 'char': this.next(); return { kind: 'lit', litType: 'char', text: c.text, start: c.start, end: c.end };
      case 'kw':
        switch (c.text) {
          case 'true': case 'false': this.next(); return { kind: 'lit', litType: 'bool', text: c.text, start: c.start, end: c.end };
          case 'null': this.next(); return { kind: 'null', start: c.start, end: c.end };
          case 'this': this.next(); return { kind: 'this', start: c.start, end: c.end };
          case 'super': this.next(); return { kind: 'super', start: c.start, end: c.end };
          case 'cast': {
            this.next(); this.expect('<'); const type = this.parseType(); this.closeGt();
            this.expect('('); const arg = this.parseExpr(); const close = this.expect(')');
            return { kind: 'cast', type, arg, start: c.start, end: close.end };
          }
          case 'new': {
            this.next(); const type = this.parseType(); let args: Expr[] | null = null; let end = type.end;
            if (this.is('(')) { this.next(); args = []; if (!this.is(')')) { for (;;) { args.push(this.parseExpr()); if (!this.accept(',')) break; } } end = this.expect(')').end; }
            return { kind: 'new', type, args, start: c.start, end };
          }
        }
        break;
      case 'op':
        if (c.text === '(') { this.next(); const inner = this.parseExpr(); const close = this.expect(')'); return { kind: 'paren', inner, start: c.start, end: close.end }; }
        if (c.text === '{') {
          this.next();
          let isColor = false; const items: Expr[] = [];
          if (this.is('{')) { // {{r,g,b,a}}
            isColor = true; this.next();
            if (!this.is('}')) { for (;;) { items.push(this.parseExpr()); if (!this.accept(',')) break; } }
            this.expect('}');
          } else if (!this.is('}')) { for (;;) { items.push(this.parseExpr()); if (!this.accept(',')) break; } }
          const close = this.expect('}');
          return { kind: 'vector', items, isColor, start: c.start, end: close.end };
        }
        break;
    }
    throw new ParseError(c.start, Math.max(c.end, c.start + 1), `Expected an expression but found ${desc(c)}`);
  }
}

function rng(t: Token): Range { return { start: t.start, end: t.end }; }
function desc(t: Token): string { return t.kind === 'eof' ? 'end of file' : `'${t.text}'`; }

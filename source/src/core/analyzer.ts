// Workspace index, type inference and checks for USL.
import { parse } from './parser';
import { ClassDecl, Expr, FileAst, Param, ProcDecl, Range, Stmt, TypeRef, VarDecl } from './ast';
import {
  Ty, UNKNOWN, T_INT, T_REAL, T_BOOL, T_STRING, T_BITSET, T_VOID, T_CHAR, T_VEC3, PRIM_NAMES, tyStr, isUnknown, isNum, parseTyStr, NativeSrc, isSoft, soften,
} from './types';

// ---------------------------------------------------------------- catalog
export interface CatMember { kind: 'method' | 'field'; static?: boolean; arities: number[]; ret?: string; retBy?: Record<string, string>; params?: Record<string, string[]>; n: number; }
export interface CatClass { members: Record<string, CatMember>; base?: string; }
export interface CatBranch { classes: Record<string, CatClass>; names: string[]; }
export interface Catalog { branches: Record<string, CatBranch>; builtins: Record<string, CatClass>; }

export const EMPTY_CATALOG: Catalog = { branches: {}, builtins: {} };

export type Branch = 'Game' | 'Server' | 'Ai' | 'leveled' | 'Other';
export function branchOf(path: string, override?: string): Branch {
  if (override && override !== 'auto') return override as Branch;
  const p = path.replace(/\\/g, '/').toLowerCase();
  if (/\/leveled\/scripts\//.test(p)) return 'leveled';
  if (/\/scripts\/server\//.test(p)) return 'Server';
  if (/\/scripts\/ai\//.test(p)) return 'Ai';
  if (/\/scripts\/game\//.test(p)) return 'Game';
  return 'Other';
}
// which catalog branch / exe name table a script branch uses
const CAT_BRANCH: Record<Branch, string[]> = { Game: ['Game'], Server: ['Server'], Ai: ['Ai', 'Server'], leveled: ['leveled', 'Game'], Other: ['Game', 'Server', 'Ai', 'leveled'] };
const EXE_OF: Record<Branch, string[]> = { Game: ['client'], Server: ['server'], Ai: ['server'], leveled: ['client'], Other: ['client', 'server'] };

// ---------------------------------------------------------------- diagnostics / symbols
export type Severity = 'error' | 'warning' | 'info' | 'hint';
export interface Diag { start: number; end: number; message: string; severity: Severity; tags?: ('unnecessary' | 'deprecated')[]; code?: string; }

export type SymDef =
  | { kind: 'class'; ci: ClassInfo }
  | { kind: 'field'; decl: VarDecl; owner: ClassInfo }
  | { kind: 'procs'; procs: ProcDecl[]; owner: ClassInfo }
  | { kind: 'local'; decl: VarDecl | Param; ty: Ty; file: string }
  | { kind: 'native'; cls: string; member?: string; info?: CatMember };
export interface SymRef { start: number; end: number; def: SymDef; ty: Ty; }
export interface MemberSite { start: number; end: number; ty: Ty; }   // from the end of the receiver to the end of the member name
export interface ProcScope { proc: ProcDecl; cls: ClassInfo; locals: { decl: VarDecl | Param; ty: Ty; start: number }[]; }

export interface CheckOptions { unknownNativeMembers: 'off' | 'hint' | 'warning'; namingPrefixes?: 'off' | 'hint' | 'warning'; unusedVariables: boolean; nullCheckOnlyVariables?: boolean; unusedParameters: boolean; deadCode: boolean; typeChecks: boolean; scriptBranch?: string; }
export const DEFAULT_OPTIONS: CheckOptions = { unknownNativeMembers: 'hint', namingPrefixes: 'warning', unusedVariables: true, unusedParameters: false, deadCode: true, typeChecks: true };

// ---------------------------------------------------------------- index
export interface SourceFile { uri: string; path: string; text: string; ast: FileAst; branch: Branch; root: string; rel: string; lib: boolean; names?: Set<string>; }

// path below .../Scripts/ (lower case), used to let a mod file replace the game's file of the same name
export function relOf(path: string): string {
  const p = path.replace(/\\/g, '/');
  const m = /^.*?\/(leveled\/)?scripts\/(.*)$/i.exec(p);
  return (m ? m[2] : p).toLowerCase();
}

// the mod folder a script belongs to (everything before .../Scripts/ or .../leveled/Scripts/)
export function rootOf(path: string): string {
  const p = path.replace(/\\/g, '/');
  const m = /^(.*?)\/(leveled\/)?scripts\//i.exec(p);
  return m ? m[1].toLowerCase() : '';
}

export class ClassInfo {
  fields = new Map<string, VarDecl>();
  procs = new Map<string, ProcDecl[]>();
  nested = new Map<string, ClassInfo>();
  base?: ClassInfo;
  nativeBase?: string;
  constructor(public qname: string, public decl: ClassDecl, public file: SourceFile, public outer?: ClassInfo) {}
  get name() { return this.decl.name; }
}

export class BranchIndex {
  classes = new Map<string, ClassInfo>();   // qualified name -> class
  declInfo = new Map<ClassDecl, ClassInfo>();
  dupClasses: { ci: ClassInfo; other: ClassInfo }[] = [];
  usedNames = new Set<string>();             // every identifier / member name used anywhere (for unused procs)
  constructor(public branch: Branch) {}
}

export interface Learner {
  member(branch: Branch, cls: string, name: string, info: { isStatic: boolean; call: boolean; args: Ty[] }): void;
  ret(branch: Branch, src: NativeSrc, ty: Ty): void;
}

export interface BaseProcInfo { nativeBase: boolean; bases: ClassDecl[]; }
export interface CheckResult { diags: Diag[]; refs: SymRef[]; file?: SourceFile; sites: MemberSite[]; procs: ProcScope[]; emptyStr?: { start: number; end: number }[]; emptyMiss?: { start: number; end: number; ty: string }[]; }
// emptyStr: 'x == ""' / 'x != ""' / 'x = ""' nodes whose other side is a string (for the format rewrite to IsEmpty() / Empty())

export class Program {
  files = new Map<string, SourceFile>();
  private indexes = new Map<string, BranchIndex>();
  private nativeNameSets = new Map<Branch, Set<string>>();
  learner?: Learner;
  constructor(public catalog: Catalog, public exeNames: Record<string, string[]> = {}) {}

  setFile(uri: string, path: string, text: string, branchOverride?: string, lib = false): SourceFile {
    const ast = parse(text);
    const f: SourceFile = { uri, path, text, ast, branch: branchOf(path, branchOverride), root: lib ? '#lib' : rootOf(path), rel: relOf(path), lib };
    const old = this.files.get(uri);
    if (old) this.invalidate(old);
    this.files.set(uri, f);
    this.invalidate(f);
    return f;
  }
  removeFile(uri: string) { const f = this.files.get(uri); if (f) { this.files.delete(uri); this.invalidate(f); } }
  private invalidate(f: SourceFile) { this.byPath = undefined; for (const k of [...this.indexes.keys()]) if (f.lib || k.startsWith(f.root + '|') || k.startsWith('#unit')) this.indexes.delete(k); }

  // ---- mod load order (see mods.ts): the script lists the game compiles
  // orders[0] = the active mods; further orders = each other mod on its own (used for that mod's folder only)
  private orders: { units: { name: string; branch: Branch; keys: string[]; set: Set<string> }[]; dirs: string[]; replacedBy: Map<string, string> }[] = [];
  private byPath?: Map<string, SourceFile>;
  setLoadOrders(orders: { units: { name: string; branch: Branch; files: string[] }[]; dirs: string[]; replaced: Map<string, string> }[]) {
    const n = (p: string) => p.replace(/\\/g, '/').toLowerCase();
    this.orders = orders.map(o => ({
      units: o.units.map(u => { const keys = u.files.map(n); return { name: u.name, branch: u.branch, keys, set: new Set(keys) }; }),
      dirs: o.dirs.map(d => n(d).replace(/\/?$/, '/')),
      replacedBy: o.replaced,
    }));
    for (const k of [...this.indexes.keys()]) if (k.startsWith('#unit')) this.indexes.delete(k);
  }
  private fileByPath(key: string): SourceFile | undefined {
    if (!this.byPath) { this.byPath = new Map(); for (const f of this.files.values()) { const k = f.path.replace(/\\/g, '/').toLowerCase(); const o = this.byPath.get(k); if (!o || (o.lib && !f.lib)) this.byPath.set(k, f); } }
    return this.byPath.get(key);
  }
  /** the script list a file is checked with: listed = the game compiles it there */
  unitOf(f: SourceFile): { o: number; i: number; name: string; listed: boolean; replacedBy?: string } | undefined {
    if (!this.orders.length) return undefined;
    const k = f.path.replace(/\\/g, '/').toLowerCase();
    for (let o = 0; o < this.orders.length; o++) {
      const us = this.orders[o].units;
      let i = us.findIndex(u => u.branch === f.branch && u.set.has(k));
      if (i < 0) i = us.findIndex(u => u.set.has(k));
      if (i >= 0) return { o, i, name: us[i].name, listed: true };
    }
    for (let o = 0; o < this.orders.length; o++) {
      const od = this.orders[o];
      if (!od.dirs.some(d => k.startsWith(d))) continue;
      const i = od.units.findIndex(u => u.branch === f.branch);
      if (i < 0) return undefined;
      return { o, i, name: od.units[i].name, listed: false, replacedBy: od.replacedBy.get(k) };
    }
    return undefined;
  }

  indexFor(f: SourceFile): BranchIndex {
    const u = this.unitOf(f);
    return u ? this.unitIndex(u.o, u.i, u.listed ? undefined : f) : this.index(f.branch, f.root);
  }
  private unitIndex(o: number, i: number, extra?: SourceFile): BranchIndex {
    const u = this.orders[o].units[i];
    const key = '#unit' + o + '.' + i + '|' + (extra?.uri ?? '');
    let ix = this.indexes.get(key);
    if (ix) return ix;
    ix = new BranchIndex(u.branch);
    const files: SourceFile[] = [];
    if (extra) files.push(extra);
    for (const k of u.keys) { const f = this.fileByPath(k); if (f && f !== extra) files.push(f); }
    for (const f of files) for (const c of f.ast.classes) this.addClass(ix, c, f);
    // a file the game doesn't compile: its classes win, no duplicate warnings against the list
    if (extra) ix.dupClasses = ix.dupClasses.filter(d => d.ci.file !== extra && d.other.file !== extra);
    this.finishIndex(ix, files);
    this.indexes.set(key, ix);
    return ix;
  }
  private addClass(ix: BranchIndex, cd: ClassDecl, f: SourceFile, outer?: ClassInfo): ClassInfo {
    const qname = outer ? outer.qname + '.' + cd.name : cd.name;
    const ci = new ClassInfo(qname, cd, f, outer);
    ix.declInfo.set(cd, ci);
    const prev = ix.classes.get(qname);
    if (prev) ix.dupClasses.push({ ci, other: prev });
    else ix.classes.set(qname, ci);
    if (outer) outer.nested.set(cd.name, ci);
    for (const m of cd.members) {
      if (m.kind === 'var') { if (!ci.fields.has(m.name)) ci.fields.set(m.name, m); }
      else if (m.kind === 'proc') { const l = ci.procs.get(m.name) ?? []; l.push(m); ci.procs.set(m.name, l); }
      else this.addClass(ix, m, f, ci);
    }
    return ci;
  }
  private finishIndex(ix: BranchIndex, own: SourceFile[]) {
    // bases
    for (const ci of ix.classes.values()) {
      const b = ci.decl.base;
      if (!b) continue;
      const r = this.lookupClass(ix, b.name, ci.outer);
      if (r && r !== ci) ci.base = r; else ci.nativeBase = b.name;
    }
    // inheritance cycles
    for (const ci of ix.classes.values()) { const seen = new Set<ClassInfo>(); let c: ClassInfo | undefined = ci; while (c) { if (seen.has(c)) { c.base = undefined; break; } seen.add(c); c = c.base; } }
    // used names
    for (const f of own) {
      if (!f.names) { f.names = new Set(); for (const t of f.ast.classes) collectNames(t, f.text, f.names); }
      for (const n of f.names) ix.usedNames.add(n);
    }
  }
  index(branch: Branch, root = ''): BranchIndex {
    const key = root + '|' + branch;
    let ix = this.indexes.get(key);
    if (ix) return ix;
    ix = new BranchIndex(branch);
    // the level editor also loads the game (client) scripts
    const sees = (b: Branch) => b === branch || branch === 'Other' || b === 'Other' || (branch === 'leveled' && b === 'Game');
    const visible = (f: SourceFile) => f.root === root && sees(f.branch);
    const add = (cd: ClassDecl, f: SourceFile) => this.addClass(ix!, cd, f);
    const own = [...this.files.values()].filter(visible).sort((a, b) => (a.branch === branch ? 0 : 1) - (b.branch === branch ? 0 : 1));
    for (const f of own) for (const c of f.ast.classes) add(c, f);
    // the game's own scripts (usl.gameScriptFolders): files the mod does not replace
    if (root !== '#lib') {
      const ownRel = new Set(own.map(f => f.rel));
      const libBranch = (f: SourceFile) => sees(f.branch);
      const dupBefore = ix.dupClasses.length;
      for (const f of this.files.values()) if (f.lib && libBranch(f) && !ownRel.has(f.rel)) for (const c of f.ast.classes) if (!ix.classes.has(c.name)) add(c, f);
      ix.dupClasses.length = dupBefore;
      for (const f of this.files.values()) if (f.lib && libBranch(f) && !ownRel.has(f.rel)) own.push(f);
    }
    this.finishIndex(ix, own);
    this.indexes.set(key, ix);
    return ix;
  }

  lookupClass(ix: BranchIndex, name: string, ctx?: ClassInfo): ClassInfo | undefined {
    const parts = name.split('.');
    let first: ClassInfo | undefined;
    for (let c = ctx; c && !first; c = c.outer) {
      // nested in c or in c's bases
      for (let b: ClassInfo | undefined = c; b && !first; b = b.base) first = b.nested.get(parts[0]);
    }
    if (!first) first = ix.classes.get(parts[0]);
    if (!first) return undefined;
    let cur: ClassInfo | undefined = first;
    for (const p of parts.slice(1)) {
      let n: ClassInfo | undefined;
      for (let b: ClassInfo | undefined = cur; b && !n; b = b.base) n = b.nested.get(p);
      cur = n; if (!cur) return undefined;
    }
    return cur;
  }

  catClass(branch: Branch, name: string): CatClass | undefined {
    for (const b of CAT_BRANCH[branch]) { const c = this.catalog.branches[b]?.classes[name]; if (c) return c; }
    return undefined;
  }
  nativeNames(branch: Branch): Set<string> {
    let s = this.nativeNameSets.get(branch);
    if (s) return s;
    s = new Set<string>();
    for (const e of EXE_OF[branch]) for (const n of this.exeNames[e] ?? []) s.add(n);
    for (const b of CAT_BRANCH[branch]) { const cb = this.catalog.branches[b]; if (!cb) continue; for (const n of cb.names) s.add(n); for (const [cn, c] of Object.entries(cb.classes)) { s.add(cn.split('.')[0]); for (const m of Object.keys(c.members)) s.add(m); } }
    this.nativeNameSets.set(branch, s);
    return s;
  }
  // names of functions that return string everywhere they are declared (script procs of all files and engine methods
  // seen in the scripts); a name that also returns something else somewhere is left out. Used to read code in comments.
  stringFunctionNames(): Set<string> {
    const str = new Set<string>(), other = new Set<string>();
    const add = (n: string, isStr: boolean) => (isStr ? str : other).add(n);
    const walk = (c: ClassDecl) => { for (const m of c.members) { if (m.kind === 'proc' && m.procKind === 'proc') add(m.name, !!m.ret && m.ret.name === 'string' && !m.ret.isArray && m.ret.ptr === 0); else if (m.kind === 'class') walk(m); } };
    for (const f of this.files.values()) f.ast.classes.forEach(walk);
    for (const cb of Object.values(this.catalog.branches)) for (const c of Object.values(cb.classes)) for (const [n, m] of Object.entries(c.members)) if (m.kind === 'method' && m.ret) add(n, m.ret === 'string');
    for (const n of other) str.delete(n);
    return str;
  }
  // for the removal of empty constructors / destructors: whether a class's direct base is an engine class, and whether a
  // script base class (or one of its script bases) has a constructor / destructor with statements
  // for the removal of empty constructors / destructors: whether a class's direct base is an engine class, and its script
  // base classes (direct base first)
  baseProcInfo(f: SourceFile): (c: ClassDecl) => BaseProcInfo | undefined {
    const ix = this.indexFor(f);
    return (c: ClassDecl) => {
      const ci = ix.declInfo.get(c);
      if (!ci || !c.base) return undefined;
      const bases: ClassDecl[] = [];
      for (let b: ClassInfo | undefined = ci.base; b; b = b.base) bases.push(b.decl);
      return { nativeBase: !ci.base, bases };
    };
  }
  isNativeClassName(branch: Branch, name: string): boolean {
    if (this.catClass(branch, name)) return true;
    const ns = this.nativeNames(branch);
    const first = name.split('.')[0];
    return (ns.has(first) || !!this.catClass(branch, first)) && /^[A-Z]/.test(name);
  }

  check(uri: string, opts: CheckOptions = DEFAULT_OPTIONS): CheckResult {
    const f = this.files.get(uri);
    if (!f) return { diags: [], refs: [], sites: [], procs: [] };
    const c = new Checker(this, f, opts);
    c.run();
    return { diags: c.diags, refs: c.refs, file: f, sites: c.sites, procs: c.procScopes, emptyStr: c.emptyStr, emptyMiss: c.emptyMiss };
  }
}

function collectNames(cd: ClassDecl, text: string, out: Set<string>) {
  // cheap: every identifier token inside proc bodies and initializers
  const walkE = (e: Expr | undefined): void => {
    if (!e) return;
    switch (e.kind) {
      case 'name': out.add(e.name); break;
      case 'member': out.add(e.name); walkE(e.obj); break;
      case 'call': walkE(e.callee); e.args.forEach(walkE); break;
      case 'index': walkE(e.obj); walkE(e.index); break;
      case 'deref': case 'addr': walkE(e.obj); break;
      case 'unary': case 'postfix': walkE(e.arg); break;
      case 'binary': walkE(e.left); walkE(e.right); break;
      case 'assign': walkE(e.target); walkE(e.value); break;
      case 'cast': walkE(e.arg); break;
      case 'new': e.args?.forEach(walkE); break;
      case 'paren': walkE(e.inner); break;
      case 'vector': e.items.forEach(walkE); break;
    }
  };
  const walkS = (s: Stmt): void => {
    switch (s.kind) {
      case 'local': s.decls.forEach(d => walkE(d.init)); break;
      case 'expr': walkE(s.expr); break;
      case 'if': s.branches.forEach(b => { walkE(b.cond); b.body.forEach(walkS); }); s.elseBody?.forEach(walkS); break;
      case 'for': walkE(s.init); walkE(s.cond); walkE(s.iter); s.body.forEach(walkS); break;
      case 'while': walkE(s.cond); s.body.forEach(walkS); break;
      case 'repeat': s.body.forEach(walkS); walkE(s.cond); break;
      case 'iterloop': walkE(s.list); walkE(s.index); s.body.forEach(walkS); break;
      case 'switch': walkE(s.expr); s.cases.forEach(c => { c.values?.forEach(walkE); c.body.forEach(walkS); }); break;
      case 'block': s.body.forEach(walkS); break;
      case 'return': walkE(s.value); break;
      case 'delete': walkE(s.expr); break;
    }
  };
  for (const m of cd.members) {
    if (m.kind === 'proc') m.body.forEach(walkS);
    else if (m.kind === 'var') walkE(m.init);
    else collectNames(m, text, out);
  }
  void text;
}

// ---------------------------------------------------------------- checker
interface Local { name: string; decl: VarDecl | Param; ty: Ty; read: boolean; written: boolean; isParam: boolean; isConst: boolean; nullChecks?: number; }
class Scope { vars = new Map<string, Local>(); constructor(public parent?: Scope) {} }

interface Ctx { cls: ClassInfo; proc?: ProcDecl; isStatic: boolean; loop: number; sw: number; }

const BUILTIN_ALIASES: Record<string, string> = {};

export class Checker {
  diags: Diag[] = [];
  refs: SymRef[] = [];
  sites: MemberSite[] = [];
  emptyStr: { start: number; end: number }[] = [];
  emptyMiss: { start: number; end: number; ty: string }[] = [];
  procScopes: ProcScope[] = [];
  curProcScope?: ProcScope;
  ix: BranchIndex;
  scope?: Scope;
  ctx!: Ctx;
  branch: Branch;
  constructor(public prog: Program, public f: SourceFile, public o: CheckOptions) {
    this.branch = f.branch;
    this.ix = prog.indexFor(f);
  }

  d(r: Range, message: string, severity: Severity = 'error', tags?: Diag['tags'], code?: string) { this.diags.push({ start: r.start, end: Math.max(r.end, r.start + 1), message, severity, tags, code }); }
  te(r: Range, message: string) { if (this.o.typeChecks) this.d(r, message, 'error', undefined, 'type'); }

  run() {
    for (const e of this.f.ast.errors) this.d(e, e.message, 'error', undefined, 'syntax');
    for (const w of this.f.ast.warnings) this.d(w, w.message, 'warning', undefined, 'syntax');
    const u = this.prog.unitOf(this.f);
    if (u && !u.listed && this.f.ast.classes.length) {
      const r = this.f.ast.classes[0].nameRange;
      this.d(r, u.replacedBy ? `The game doesn't compile this file: the active mods replace it with ${shortPath(u.replacedBy)}` : `The game doesn't compile this file: it is not listed in ${u.name} of the active mods`, 'hint', undefined, 'notCompiled');
    }
    for (const dc of this.ix.dupClasses) if (dc.ci.file === this.f) this.d(dc.ci.decl.nameRange, `Class '${dc.ci.qname}' is also defined in ${shortPath(dc.other.file.path)} (only one of the two files may be compiled)`, 'warning');
    for (const cd of this.f.ast.classes) this.checkClass(this.findInfo(cd));
  }
  findInfo(cd: ClassDecl): ClassInfo | undefined { return this.ix.declInfo.get(cd); }

  checkClass(ci: ClassInfo | undefined) {
    if (!ci || ci.file !== this.f) {
      // duplicate class: check it standalone
      if (!ci) return;
    }
    const cd = ci.decl;
    if (cd.base) {
      this.ctx = { cls: ci.outer ?? ci, isStatic: true, loop: 0, sw: 0 };
      const bt = this.typeOf(cd.base, ci.outer);
      if (bt.k === 'class') this.refs.push({ start: cd.base.nameRange.start, end: cd.base.nameRange.end, def: bt.native ? { kind: 'native', cls: bt.n } : { kind: 'class', ci: this.prog.lookupClass(this.ix, bt.n, ci.outer)! }, ty: bt });
    }
    this.refs.push({ start: cd.nameRange.start, end: cd.nameRange.end, def: { kind: 'class', ci }, ty: { k: 'classref', n: ci.qname, native: false } });
    for (const m of cd.members) {
      if (m.kind === 'var') { this.refs.push({ start: m.nameRange.start, end: m.nameRange.end, def: { kind: 'field', decl: m, owner: ci }, ty: UNKNOWN }); if (!m.isConst) this.checkPrefix(m.name, m.nameRange, m.type, m.mods.isStatic ? 'static' : 'member'); }
      else if (m.kind === 'proc' && m.procKind === 'proc') this.refs.push({ start: m.nameRange.start, end: m.nameRange.end, def: { kind: 'procs', procs: ci.procs.get(m.name) ?? [m], owner: ci }, ty: UNKNOWN });
    }
    // duplicate members
    const seen = new Map<string, Range>();
    for (const m of cd.members) {
      if (m.kind === 'var' || m.kind === 'class') {
        const p = seen.get(m.name);
        if (p) this.d(m.nameRange, `'${m.name}' is already declared in this class`);
        else seen.set(m.name, m.nameRange);
      }
    }
    for (const [name, list] of ci.procs) {
      if (seen.has(name)) this.d(list[0].nameRange, `'${name}' is both a member and a procedure`);
      const sigs = new Map<string, ProcDecl>();
      for (const p of list) {
        const sig = p.params.map(x => (x.isRef ? 'ref ' : '') + x.type.prefix + x.type.name).join(',');
        if (sigs.has(sig)) this.d(p.nameRange, `'${name}(${sig})' is already declared in this class`);
        sigs.set(sig, p);
      }
    }
    for (const m of cd.members) {
      if (m.kind === 'class') { this.checkClass(this.findInfo(m)); continue; }
      this.ctx = { cls: ci, isStatic: m.mods.isStatic, loop: 0, sw: 0 };
      if (m.kind === 'var') {
        const t = this.typeOf(m.type, ci);
        if (m.init && m.type.prefix.startsWith('array')) this.d(m.init, `An array can't be initialised in its declaration (compiler: "initialisation of array '' not allowed")`, 'error', undefined, 'arrayinit');
        if (m.init) { this.scope = undefined; const it = this.expr(m.init); this.assignable(t, it, m.init, `initialize '${m.name}'`); }
        else if (m.isConst) this.d(m.nameRange, `Constant '${m.name}' needs a value`);
      } else this.checkProc(ci, m);
    }
    // unused non-exported procedures
    if (this.o.deadCode) {
      for (const m of cd.members) {
        if (m.kind !== 'proc' || m.procKind !== 'proc' || m.mods.isExport) continue;
        if (this.ix.usedNames.has(m.name)) continue;
        if (this.overridesBase(ci, m.name)) continue;
        this.d(m.nameRange, `Procedure '${m.name}' is never used`, 'warning', ['unnecessary'], 'unused');
      }
    }
  }
  overridesBase(ci: ClassInfo, name: string): boolean {
    for (let b = ci.base; b; b = b.base) if (b.procs.has(name)) return true;
    // a native base may call it (event handlers like OnInit, HandleEvent...)
    let root: ClassInfo = ci; while (root.base) root = root.base;
    return !!root.nativeBase;
  }

  checkProc(ci: ClassInfo, p: ProcDecl) {
    this.ctx = { cls: ci, proc: p, isStatic: p.mods.isStatic, loop: 0, sw: 0 };
    this.scope = new Scope();
    this.curProcScope = { proc: p, cls: ci, locals: [] };
    this.procScopes.push(this.curProcScope);
    if (p.ret) this.typeOf(p.ret, ci);
    for (const prm of p.params) {
      const t = this.typeOf(prm.type, ci);
      this.checkPrefix(prm.name, prm.nameRange, prm.type, prm.isRef ? 'refparam' : 'param');
      if (this.scope.vars.has(prm.name)) this.d(prm.nameRange, `Duplicate parameter '${prm.name}'`);
      this.scope.vars.set(prm.name, { name: prm.name, decl: prm, ty: t, read: false, written: false, isParam: true, isConst: false });
      this.curProcScope.locals.push({ decl: prm, ty: t, start: prm.start });
      this.refs.push({ start: prm.nameRange.start, end: prm.nameRange.end, def: { kind: 'local', decl: prm, ty: t, file: this.f.uri }, ty: t });
    }
    const falls = this.block(p.body, true);
    const ret = p.ret ? this.typeOf(p.ret, ci, true) : T_VOID;
    if (falls && !(ret.k === 'prim' && ret.n === 'void') && p.procKind === 'proc' && p.body.length > 0)
      this.d(p.endRange, `Not all paths of '${p.name}' return a value`, 'warning', undefined, 'return');
    this.popScope();
  }

  popScope() {
    const s = this.scope!;
    for (const v of s.vars.values()) {
      if (v.read) continue;
      if (!v.isParam && v.nullChecks && this.o.unusedVariables) {
        if (this.o.nullCheckOnlyVariables === false) continue;
        // only 'x==null' / 'x!=null': the value itself is never used
        this.d(v.decl.nameRange, `Variable '${v.name}' is only compared with null, its value is never used`, 'warning', ['unnecessary'], 'unused');
        continue;
      }
      if (v.isParam) {
        if (this.o.unusedParameters && !(v.decl as Param).isRef) this.d(v.decl.nameRange, `Parameter '${v.name}' is never used`, 'hint', ['unnecessary'], 'unused');
      } else if (this.o.unusedVariables) {
        this.d(v.decl.nameRange, v.written ? `Variable '${v.name}' is assigned but never read` : `Variable '${v.name}' is never used`, 'warning', ['unnecessary'], 'unused');
      }
    }
    this.scope = s.parent;
  }

  // ----- types
  typeOf(tr: TypeRef, ctx?: ClassInfo, silent = false): Ty {
    let base: Ty;
    if (tr.name === 'procref') {
      const args = tr.args.map(a => this.typeOf(a, ctx, silent));
      base = { k: 'procref', ret: args[0] ?? T_VOID, params: args.slice(1) };
    } else if (PRIM_NAMES.has(tr.name)) base = { k: 'prim', n: tr.name };
    else {
      const ci = this.prog.lookupClass(this.ix, tr.name, ctx ?? this.ctx?.cls);
      if (ci) { base = { k: 'class', n: ci.qname, native: false }; if (!silent) this.pushQualifiedRefs(tr.nameRange, ci, base); }
      else if (this.prog.isNativeClassName(this.branch, tr.name)) { base = { k: 'class', n: tr.name, native: true }; if (!silent) this.refs.push({ start: tr.nameRange.start, end: tr.nameRange.end, def: { kind: 'native', cls: tr.name }, ty: base }); }
      else if (this.prog.learner && /^[CI][A-Z]/.test(tr.name.split('.').pop()!)) { base = { k: 'class', n: tr.name, native: true }; this.prog.learner.member(this.branch, tr.name, '#type', { isStatic: true, call: false, args: [] }); }
      else { if (!silent) this.d(tr.nameRange, `Unknown type '${tr.name}'`); base = UNKNOWN; }
    }
    // prefix: read right to left: 'array ^CFoo' = array of ptr; '^array string' = ptr to array
    const parts = tr.prefix.replace(/\^/g, ' ^ ').trim().split(/\s+/).filter(Boolean);
    let t = base;
    for (let i = parts.length - 1; i >= 0; i--) t = parts[i] === '^' ? { k: 'ptr', to: t } : { k: 'array', of: t };
    return t;
  }

  // ----- statements; returns true if the end of the block is reachable
  block(stmts: Stmt[], newScope: boolean): boolean {
    if (newScope && this.scope && stmts !== this.ctx.proc?.body) this.scope = new Scope(this.scope);
    let reachable = true; let reported = false;
    for (const s of stmts) {
      if (!reachable && !reported && s.kind !== 'empty' && this.o.deadCode) {
        const last = stmts[stmts.length - 1];
        this.d({ start: s.start, end: last.end }, 'Unreachable code', 'warning', ['unnecessary'], 'deadcode');
        reported = true;
      }
      const r = this.stmt(s);
      if (!r) reachable = false;
    }
    if (newScope && this.scope && stmts !== this.ctx.proc?.body) this.popScope();
    return reachable;
  }

  stmt(s: Stmt): boolean {
    switch (s.kind) {
      case 'empty': return true;
      case 'local': {
        for (const d of s.decls) {
          const t = this.typeOf(d.type, this.ctx.cls);
          const sc = this.scope!;
          if (sc.vars.has(d.name)) this.d(d.nameRange, `'${d.name}' is already declared in this block`);
          else if (this.lookupLocal(d.name, sc.parent) && this.o.unusedVariables) this.d(d.nameRange, `'${d.name}' hides a variable of an outer block`, 'hint', undefined, 'shadow');
          if (!d.isConst) this.checkPrefix(d.name, d.nameRange, d.type, d.mods.isStatic ? 'static' : 'local');
          const loc: Local = { name: d.name, decl: d, ty: t, read: false, written: !!d.init, isParam: false, isConst: d.isConst || d.mods.isStatic };
          sc.vars.set(d.name, loc);
          this.curProcScope?.locals.push({ decl: d, ty: t, start: d.start });
          this.refs.push({ start: d.nameRange.start, end: d.nameRange.end, def: { kind: 'local', decl: d, ty: t, file: this.f.uri }, ty: t });
          if (d.init && d.type.prefix.startsWith('array')) this.d(d.init, `An array can't be initialised in its declaration (compiler: "initialisation of array '' not allowed"); assign it in a separate statement`, 'error', undefined, 'arrayinit');
          if (d.init) {
            const before = loc.read;
            const it = this.expr(d.init, t);
            if (!before && loc.read) { loc.read = false; this.d(d.init, `'${d.name}' is used in its own initializer (its value is not set yet)`, 'warning', undefined, 'selfinit'); }
            this.assignable(t, it, d.init, `initialize '${d.name}'`);
          } else if (d.isConst) this.d(d.nameRange, `Constant '${d.name}' needs a value`);
        }
        return true;
      }
      case 'expr': {
        this.expr(s.expr);
        let e = s.expr; while (e.kind === 'paren') e = e.inner;
        if (!['assign', 'call', 'postfix', 'unary', 'error', 'new'].includes(e.kind) && !(e.kind === 'binary' && (e.op === '<<' || e.op === '>>')) || (e.kind === 'unary' && e.op !== '++' && e.op !== '--'))
          this.d(e, 'Expression has no effect', 'warning', undefined, 'noeffect');
        return true;
      }
      case 'if': {
        let anyFalls = false; let constTrue = false;
        for (const b of s.branches) {
          const ct = this.cond(b.cond);
          if (constTrue) { if (this.o.deadCode) this.d(b.cond, 'Unreachable branch: an earlier condition is always true', 'warning', ['unnecessary'], 'deadcode'); }
          else if (ct === false && this.o.deadCode) this.d(b.cond, 'Condition is always false: this branch never runs', 'warning', ['unnecessary'], 'deadcode');
          else if (ct === true) constTrue = true;
          if (this.block(b.body, true)) anyFalls = true;
        }
        if (s.elseBody) { if (this.block(s.elseBody, true)) anyFalls = true; }
        else if (!constTrue) anyFalls = true;
        return anyFalls;
      }
      case 'for': {
        this.scope = new Scope(this.scope);
        if (s.init) this.expr(s.init);
        const ct = s.cond ? this.cond(s.cond) : true;
        if (s.iter) this.expr(s.iter);
        this.ctx.loop++;
        const hasBreak = containsBreak(s.body);
        const bodyFalls = this.block(s.body, true);
        this.ctx.loop--;
        this.popScope();
        this.onceLoop(s, bodyFalls);
        if (ct === false && this.o.deadCode) this.d(s.cond!, 'Condition is always false: the loop never runs', 'warning', undefined, 'deadcode');
        return !(ct === true && !hasBreak);
      }
      case 'while': {
        const ct = this.cond(s.cond);
        this.ctx.loop++; const hasBreak = containsBreak(s.body); const bodyFalls = this.block(s.body, true); this.ctx.loop--;
        this.onceLoop(s, bodyFalls);
        if (ct === false && this.o.deadCode) this.d(s.cond, 'Condition is always false: the loop never runs', 'warning', undefined, 'deadcode');
        return !(ct === true && !hasBreak);
      }
      case 'repeat': {
        this.ctx.loop++; const hasBreak = containsBreak(s.body); this.block(s.body, true); this.ctx.loop--;
        const ct = this.cond(s.cond);
        return !(ct === false && !hasBreak);
      }
      case 'iterloop': {
        this.expr(s.list);
        this.scope = new Scope(this.scope);
        if (s.index.kind === 'name' && !this.lookupLocal(s.index.name)) {
          const fake: VarDecl = { kind: 'var', mods: { isExport: false, isStatic: false }, isConst: false, type: { kind: 'type', isArray: false, ptr: 0, prefix: '', name: 'int', args: [], nameRange: s.index, start: s.index.start, end: s.index.end }, name: s.index.name, nameRange: { start: s.index.start, end: s.index.end }, isMember: false, start: s.index.start, end: s.index.end };
          this.scope.vars.set(s.index.name, { name: s.index.name, decl: fake, ty: T_INT, read: true, written: true, isParam: false, isConst: false });
          this.refs.push({ start: s.index.start, end: s.index.end, def: { kind: 'local', decl: fake, ty: T_INT, file: this.f.uri }, ty: T_INT });
        } else this.expr(s.index, undefined, true);
        this.ctx.loop++; const bodyFalls = this.block(s.body, true); this.ctx.loop--;
        this.popScope();
        this.onceLoop(s, bodyFalls);
        return true;
      }
      case 'switch': {
        const st = this.expr(s.expr);
        let anyFalls = false; let hasDefault = false;
        for (const c of s.cases) {
          if (c.values) for (const v of c.values) { const vt = this.expr(v); this.comparable(st, vt, v); }
          else hasDefault = true;
          this.ctx.sw++;
          if (this.block(c.body, true) || containsBreak(c.body)) anyFalls = true;
          this.ctx.sw--;
        }
        return anyFalls || !hasDefault;
      }
      case 'block': return this.block(s.body, true);
      case 'return': {
        const p = this.ctx.proc;
        const rt = p?.ret ? this.typeOf(p.ret, this.ctx.cls, true) : T_VOID;
        const isVoid = rt.k === 'prim' && rt.n === 'void';
        if (s.value) {
          const vt = this.expr(s.value, rt);
          if (isVoid && !isUnknown(vt) && !(vt.k === 'prim' && vt.n === 'void')) this.te(s.value, `'${p?.name}' returns void; it cannot return a value`);
          else this.assignable(rt, vt, s.value, 'return');
        } else if (!isVoid) this.te(s, `'${p?.name}' must return a value of type ${tyStr(rt)}`);
        return false;
      }
      case 'break': case 'continue':
        if (this.ctx.loop === 0 && (s.kind === 'continue' || this.ctx.sw === 0)) this.d(s, `'${s.kind}' outside of a loop`);
        return false;
      case 'delete': {
        const t = this.expr(s.expr);
        if (this.o.typeChecks && !isUnknown(t) && t.k !== 'ptr' && t.k !== 'null') this.te(s.expr, `'delete' needs a pointer, not ${tyStr(t)}`);
        return true;
      }
    }
  }

  // 'COuter.CInner' written as one type name: a ref for each class segment (rename / references of COuter find it)
  pushQualifiedRefs(r: Range, ci: ClassInfo, ty: Ty) {
    const text = this.f.text.slice(r.start, r.end);
    let end = r.end; let c: ClassInfo | undefined = ci;
    let segEnd = text.length;
    while (c) {
      const segStart = text.lastIndexOf(c.name, segEnd - c.name.length);
      if (segStart < 0 || text.slice(segStart, segStart + c.name.length) !== c.name) break;
      this.refs.push({ start: r.start + segStart, end: r.start + segStart + c.name.length, def: { kind: 'class', ci: c }, ty: c === ci ? ty : { k: 'classref', n: c.qname, native: false } });
      segEnd = segStart - 1; // skip the '.'
      if (segEnd <= 0) break;
      c = c.outer;
    }
    void end;
  }

  // Naming convention of the SEK / MIRAGE scripts: scope prefix (m_ member, ms_ static, p_ parameter, p_r / po_r ref
  // parameter, none for locals) + type letters: a = array, p = pointer, then i int, f real, b bool, s string, v vec3/vec2,
  // dw bitset, c char, q Quat, m mat4, h SHWND / CHash..., px ...Ptr smart pointers, as CStringArray, x anything else
  // (classes, structs, procref, color, point...). E.g. m_apxButtons, p_rxList, po_rbFound.
  checkPrefix(name: string, r: Range, t: TypeRef, kind: 'member' | 'static' | 'param' | 'refparam' | 'local') {
    const sev = this.o.namingPrefixes ?? 'warning';
    if (sev === 'off' || this.f.lib) return;
    const codes = typeCodes(t);
    const scopes = kind === 'member' ? ['m_'] : kind === 'static' ? ['ms_'] : kind === 'param' ? ['p_'] : kind === 'refparam' ? ['p_r', 'po_r'] : [''];
    // after the prefix: the end of the name, a capital letter or a digit ('iCount', 'i', 'v2'); not '_' or lowercase
    const ok = (pre: string) => name.startsWith(pre) && (name.length === pre.length || /[A-Z0-9]/.test(name[pre.length]));
    for (const sc of scopes) for (const c of codes) if (ok(sc + c)) return;
    for (const sc of scopes) for (const c of codes) if (name.startsWith(sc + c) && name.length > (sc + c).length) {
      this.d(r, `'${name}': after the prefix '${sc + c}' the name must go on with a capital letter or a digit`, sev, undefined, 'prefix');
      return;
    }
    const want = scopes.map(sc => sc + codes[0]).join("' or '");
    const tn = (t.isArray ? 'array ' : '') + t.prefix.replace(/array\s*/g, '').trim() + t.name;
    this.d(r, `'${name}' should start with '${want}' (${kind === 'local' ? 'local' : kind === 'static' ? 'static member' : kind === 'member' ? 'member' : kind === 'refparam' ? 'ref parameter' : 'parameter'} of type ${tn})`, sev, undefined, 'prefix');
  }

  // a loop whose body always leaves in the first pass (every path returns / breaks, no continue)
  onceLoop(s: Stmt & { body: Stmt[] }, bodyFalls: boolean) {
    if (bodyFalls || !this.o.deadCode || containsContinue(s.body) || s.body.length === 0) return;
    const last = s.body[s.body.length - 1];
    if (last.kind === 'break') return; // deliberate "first entry only" loop
    this.d({ start: s.start, end: s.start + 3 }, 'The loop always ends in its first pass: every path of its body returns or breaks', 'warning', undefined, 'onceloop');
  }

  // condition: returns true/false if constant
  cond(e: Expr): boolean | undefined {
    const t = this.expr(e, T_BOOL);
    if (this.o.typeChecks && !isUnknown(t) && !isSoft(t) && !(t.k === 'prim' && t.n === 'bool')) this.te(e, `Condition must be bool, not ${tyStr(t)}`);
    const inner = e.kind === 'paren' ? e.inner : e;
    if (inner.kind === 'lit' && inner.litType === 'bool') return inner.text === 'true';
    if (inner.kind === 'unary' && inner.op === '!' && inner.arg.kind === 'lit' && inner.arg.litType === 'bool') return inner.arg.text !== 'true';
    return undefined;
  }

  lookupLocal(name: string, s = this.scope): Local | undefined {
    for (let c = s; c; c = c.parent) { const v = c.vars.get(name); if (v) return v; }
    return undefined;
  }

  // ----- member lookup in script classes
  findMember(ci: ClassInfo, name: string): { kind: 'field'; decl: VarDecl; owner: ClassInfo } | { kind: 'procs'; procs: ProcDecl[]; owner: ClassInfo } | { kind: 'class'; ci: ClassInfo } | null {
    for (let c: ClassInfo | undefined = ci; c; c = c.base) {
      const f = c.fields.get(name); if (f) return { kind: 'field', decl: f, owner: c };
      const p = c.procs.get(name); if (p) {
        // collect overloads from bases too
        const all = [...p];
        for (let b = c.base; b; b = b.base) { const bp = b.procs.get(name); if (bp) for (const x of bp) if (!all.some(y => y.params.length === x.params.length)) all.push(x); }
        return { kind: 'procs', procs: all, owner: c };
      }
      const n = c.nested.get(name); if (n) return { kind: 'class', ci: n };
    }
    return null;
  }
  nativeRoot(ci: ClassInfo): string | undefined { let c: ClassInfo | undefined = ci; while (c) { if (c.nativeBase) return c.nativeBase; c = c.base; } return undefined; }

  nativeMember(cls: string, name: string, r: Range, isStatic: boolean, call: Expr[] | null): Ty {
    const cc = this.prog.catClass(this.branch, cls) ?? this.prog.catalog.builtins[cls];
    const m = cc?.members[name];
    const argTys = call ? call.map(a => this.expr(a)) : [];
    this.prog.learner?.member(this.branch, cls, name, { isStatic, call: !!call, args: argTys });
    if (cls === 'Math' && call && ['Min', 'Max', 'Clamp', 'Abs'].includes(name)) {
      // overloaded for int and real: the result has the type of the arguments
      if (m) this.refs.push({ start: r.start, end: r.end, def: { kind: 'native', cls, member: name, info: m }, ty: UNKNOWN });
      if (!argTys.every(t => isNum(t))) return UNKNOWN;
      const res = argTys.some(t => t.k === 'prim' && t.n === 'real') ? T_REAL : T_INT;
      return argTys.some(isSoft) ? soften(res) : res;
    }
    if (m) {
      this.refs.push({ start: r.start, end: r.end, def: { kind: 'native', cls, member: name, info: m }, ty: UNKNOWN });
      if (call && this.o.typeChecks && m.kind === 'method' && m.arities.length && !m.arities.includes(call.length) && m.n >= 3)
        this.d(r, `'${cls}.${name}' is called with ${m.arities.join(' or ')} argument(s) in the scripts, here with ${call.length}`, 'warning', undefined, 'arity');
      const rt = parseTyStr((call && m.retBy?.[call.length]) || m.ret, n => this.prog.isNativeClassName(this.branch, n) || !this.prog.lookupClass(this.ix, n));
      // simple return types seen many times are reliable; pointers and classes stay 'soft' (no type errors from them)
      if (!isUnknown(rt)) return rt.k === 'prim' && ['int', 'real', 'bool', 'string'].includes(rt.n) && m.n >= 10 && !m.retBy ? rt : soften(this.fixClassTy(rt));
      return { k: 'unknown', src: { cls, member: name, arity: call ? call.length : -1 } };
    }
    if (!this.prog.nativeNames(this.branch).has(name) && this.o.unknownNativeMembers !== 'off' && !PRIM_NAMES.has(cls) && cls !== 'array')
      this.d(r, `'${name}' is not a known member of engine class '${cls}'`, this.o.unknownNativeMembers === 'warning' ? 'warning' : 'hint', undefined, 'native');
    else if (!m && (PRIM_NAMES.has(cls) || cls === 'array') && this.o.unknownNativeMembers !== 'off' && !this.prog.nativeNames(this.branch).has(name))
      this.d(r, `'${name}' is not a known method of ${cls}`, this.o.unknownNativeMembers === 'warning' ? 'warning' : 'hint', undefined, 'native');
    return { k: 'unknown', src: { cls, member: name, arity: call ? call.length : -1 } };
  }
  fixClassTy(t: Ty): Ty {
    if (t.k === 'class') { const ci = this.prog.lookupClass(this.ix, t.n); return ci ? { k: 'class', n: ci.qname, native: false } : { ...t, native: true }; }
    if (t.k === 'ptr') return { k: 'ptr', to: this.fixClassTy(t.to) };
    if (t.k === 'array') return { k: 'array', of: this.fixClassTy(t.of) };
    return t;
  }

  // ----- expressions
  expr(e: Expr, expected?: Ty, isWrite = false): Ty {
    const t = this.expr0(e, expected, isWrite);
    if (expected && t.k === 'unknown' && t.src && !isUnknown(expected)) this.prog.learner?.ret(this.branch, t.src, expected);
    return t;
  }

  expr0(e: Expr, expected: Ty | undefined, isWrite: boolean): Ty {
    switch (e.kind) {
      case 'error': return UNKNOWN;
      case 'lit': return litTy(e.litType);
      case 'null': return { k: 'null' };
      case 'paren': return this.expr(e.inner, expected);
      case 'vector': {
        for (const it of e.items) this.expr(it);
        if (e.isColor) return { k: 'prim', n: 'color' };
        if (expected && expected.k === 'prim' && ['vec3', 'vec2', 'color', 'point', 'rect'].includes(expected.n)) return expected;
        if (expected && expected.k === 'class') return expected;
        return e.items.length === 2 ? { k: 'prim', n: 'vec2' } : e.items.length === 4 ? UNKNOWN : T_VEC3;
      }
      case 'this': return { k: 'ptr', to: { k: 'class', n: this.ctx.cls.qname, native: false } };
      case 'super': return this.ctx.cls.base ? { k: 'class', n: this.ctx.cls.base.qname, native: false } : this.nativeRoot(this.ctx.cls) ? { k: 'class', n: this.nativeRoot(this.ctx.cls)!, native: true } : UNKNOWN;
      case 'name': return this.nameExpr(e, isWrite, null);
      case 'member': return this.memberExpr(e, null);
      case 'call': {
        if (e.callee.kind === 'name') return this.nameExpr(e.callee, false, e.args, e);
        if (e.callee.kind === 'member') return this.memberExpr(e.callee, e.args, e);
        const ct = this.expr(e.callee);
        for (const a of e.args) this.expr(a);
        if (ct.k === 'procref') return ct.ret;
        return UNKNOWN;
      }
      case 'index': {
        const ot = this.expr(e.obj);
        const it = this.expr(e.index);
        if (ot.k === 'array') { if (this.o.typeChecks && !isUnknown(it) && !(it.k === 'prim' && it.n === 'int')) this.te(e.index, `Array index must be int, not ${tyStr(it)}`); return ot.of; }
        if (ot.k === 'class' && ot.native) {
          if (ot.n === 'CObjList') return { k: 'class', n: 'CObjHndl', native: true };
          if (ot.n === 'CPropDB' || ot.n === 'CPropDB.CNode') return { k: 'class', n: 'CPropDB.CNode', native: true };
          if (ot.n === 'CObjQuery') return UNKNOWN;
          if (ot.n === 'CAiObjWrapList') return { k: 'class', n: 'CAiObjWrap', native: true };   // op_Index: ref CAiObjWrap (AI binding table)
          return UNKNOWN;
        }
        if (ot.k === 'prim' && ot.n === 'string') return T_CHAR;
        if (this.o.typeChecks && !isUnknown(ot) && ot.k !== 'class') this.te(e.obj, `${tyStr(ot)} cannot be indexed`);
        return UNKNOWN;
      }
      case 'deref': {
        const ot = this.expr(e.obj);
        if (ot.k === 'ptr') return ot.to;
        if (ot.k === 'unknown') { return ot.src ? { k: 'unknown' } : UNKNOWN; }
        if (this.o.typeChecks && ot.k !== 'null') this.te(e, `'^' needs a pointer, not ${tyStr(ot)}`);
        return UNKNOWN;
      }
      case 'addr': {
        const ot = this.expr(e.obj);
        if (isUnknown(ot)) return UNKNOWN;
        if (ot.k === 'procs') return ot;
        return { k: 'ptr', to: ot };
      }
      case 'unary': {
        const at = this.expr(e.arg, e.op === '!' ? T_BOOL : undefined, e.op === '++' || e.op === '--');
        if (e.op === '!') { if (this.o.typeChecks && !isUnknown(at) && !isSoft(at) && !(at.k === 'prim' && at.n === 'bool')) this.te(e.arg, `'!' needs bool, not ${tyStr(at)}`); return T_BOOL; }
        if (e.op === '+') return at;
        if (e.op === '-') { if (this.o.typeChecks && !isUnknown(at) && !isNum(at) && !(at.k === 'prim' && (at.n === 'vec3' || at.n === 'vec2'))) this.te(e.arg, `'${e.op}' needs a number, not ${tyStr(at)}`); return at; }
        if (e.op === '~') return at;
        this.lvalue(e.arg);
        this.markRead(e.arg); // ++x / --x read the old value, like x++ (e.g. if(++iCnt > 1))
        return at;
      }
      case 'postfix': { const at = this.expr(e.arg, undefined, true); this.lvalue(e.arg); this.markRead(e.arg); return at.k === 'array' ? T_INT : at; }
      case 'binary': return this.binary(e);
      case 'assign': {
        const tt = this.expr(e.target, undefined, e.op === '=');
        if (e.op !== '=') this.markRead(e.target);
        const vt = this.expr(e.value, tt);
        this.lvalue(e.target);
        if (e.op === '=') this.assignable(tt, vt, e.value, 'assign');
        if (e.op === '=' && isEmptyLit(e.value) && isStrLike(tt)) this.emptyStr.push({ start: e.start, end: e.end });
        else this.binaryTypes(e.op.slice(0, -1), tt, vt, e);
        return tt;
      }
      case 'cast': {
        const t0 = this.typeOf(e.type, this.ctx.cls);
        const t: Ty = t0.k === 'ptr' || isUnknown(t0) ? t0 : { k: 'ptr', to: t0 }; // cast<CFoo>(p) gives ^CFoo
        const at = this.expr(e.arg);
        if (this.o.typeChecks && !isUnknown(at) && at.k !== 'ptr' && at.k !== 'null') this.te(e.arg, `cast<> needs a pointer, not ${tyStr(at)}`);
        return t;
      }
      case 'new': {
        const t = this.typeOf(e.type, this.ctx.cls);
        const args = e.args ?? [];
        if (t.k === 'class' && !t.native) {
          const ci = this.prog.lookupClass(this.ix, t.n)!;
          const ctors = ci.procs.get('constructor') ?? [];
          const argTys = args.map(a => this.expr(a));
          if (ctors.length) this.pickOverload(ctors, args, argTys, e, `constructor of '${ci.qname}'`);
          else if (args.length && !this.nativeRoot(ci)) this.te(e, `'${ci.qname}' has no constructor with arguments`);
        } else for (const a of args) this.expr(a);
        return { k: 'ptr', to: t };
      }
    }
  }

  markRead(e: Expr) {
    if (e.kind === 'name') { const v = this.lookupLocal(e.name); if (v) v.read = true; }
  }

  lvalue(e: Expr) {
    const x = e.kind === 'paren' ? e.inner : e;
    if (x.kind === 'name') {
      const v = this.lookupLocal(x.name);
      if (v?.isConst && !(v.decl.kind === 'var' && v.decl.mods.isStatic)) this.d(x, `Cannot assign to constant '${x.name}'`);
      else if (!v) { const m = this.findMember(this.ctx.cls, x.name); if (m?.kind === 'field' && m.decl.isConst) this.d(x, `Cannot assign to constant '${x.name}'`); else if (m?.kind === 'procs' || m?.kind === 'class') this.d(x, `'${x.name}' is not a variable`); }
      return;
    }
    if (x.kind === 'member' || x.kind === 'index' || x.kind === 'deref') return;
    if (x.kind === 'call') return; // ref-returning procs (proc ref int Get())
    this.d(x, 'Cannot assign to this expression');
  }

  nameExpr(e: Expr & { kind: 'name' }, isWrite: boolean, call: Expr[] | null, callExpr?: Expr): Ty {
    const name = e.name;
    const local = call ? undefined : this.lookupLocal(name);
    if (local) {
      if (!isWrite) local.read = true; else local.written = true;
      this.refs.push({ start: e.start, end: e.end, def: { kind: 'local', decl: local.decl, ty: local.ty, file: this.f.uri }, ty: local.ty });
      return local.ty;
    }
    if (call) { const lv = this.lookupLocal(name); if (lv) { lv.read = true; for (const a of call) this.expr(a); return lv.ty.k === 'procref' ? lv.ty.ret : UNKNOWN; } }
    // members of the class chain, then outer classes
    for (let c: ClassInfo | undefined = this.ctx.cls; c; c = c.outer) {
      const m = this.findMember(c, name);
      if (m) return this.useMember(m, e, call, callExpr, c !== this.ctx.cls);
    }
    if (!call) {
      const ci = this.prog.lookupClass(this.ix, name, this.ctx.cls);
      if (ci) { this.refs.push({ start: e.start, end: e.end, def: { kind: 'class', ci }, ty: { k: 'classref', n: ci.qname, native: false } }); return { k: 'classref', n: ci.qname, native: false }; }
      if (this.prog.catClass(this.branch, name) || this.prog.catalog.builtins[name]) { this.refs.push({ start: e.start, end: e.end, def: { kind: 'native', cls: name }, ty: UNKNOWN }); return { k: 'classref', n: name, native: true }; }
    }
    // inherited from an engine class?
    for (let c: ClassInfo | undefined = this.ctx.cls; c; c = c.outer) {
      const nr = this.nativeRoot(c);
      if (nr) {
        const cc = this.prog.catClass(this.branch, nr);
        if (cc?.members[name] || this.prog.nativeNames(this.branch).has(name)) return this.nativeMember(nr, name, e, false, call);
      }
    }
    if (!call && this.prog.isNativeClassName(this.branch, name)) return { k: 'classref', n: name, native: true };
    if (this.prog.nativeNames(this.branch).has(name)) {
      const nr = this.nativeRoot(this.ctx.cls);
      if (nr) return this.nativeMember(nr, name, e, false, call);
      if (call) for (const a of call) this.expr(a);
      return UNKNOWN;
    }
    if (this.prog.learner) { // building the catalog: engine classes / inherited engine members the name tables miss
      if (!call && /^C[A-Z]/.test(name)) return { k: 'classref', n: name, native: true };
      const nr = this.nativeRoot(this.ctx.cls);
      if (nr) return this.nativeMember(nr, name, e, false, call);
    }
    if (call) for (const a of call) this.expr(a);
    this.d(e, `Unknown name '${name}'`, 'error', undefined, 'unknown');
    return UNKNOWN;
  }

  useMember(m: NonNullable<ReturnType<Checker['findMember']>>, r: Range & { start: number }, call: Expr[] | null, callExpr: Expr | undefined, fromOuter: boolean): Ty {
    void fromOuter;
    if (m.kind === 'field') {
      const t = this.typeOf(m.decl.type, m.owner, true);
      this.refs.push({ start: r.start, end: r.end, def: { kind: 'field', decl: m.decl, owner: m.owner }, ty: t });
      if (call) { for (const a of call) this.expr(a); if (t.k === 'procref') return t.ret; if (this.o.typeChecks) this.te(r, `'${m.decl.name}' is not a procedure`); return UNKNOWN; }
      return t;
    }
    if (m.kind === 'class') {
      this.refs.push({ start: r.start, end: r.end, def: { kind: 'class', ci: m.ci }, ty: { k: 'classref', n: m.ci.qname, native: false } });
      if (call) { for (const a of call) this.expr(a); this.te(r, `'${m.ci.name}' is a class, not a procedure`); }
      return { k: 'classref', n: m.ci.qname, native: false };
    }
    this.refs.push({ start: r.start, end: r.end, def: { kind: 'procs', procs: m.procs, owner: m.owner }, ty: UNKNOWN });
    if (!call) return { k: 'procs', owner: m.owner.qname, name: m.procs[0].name, native: false };
    const argTys = call.map((a, i) => this.expr(a, undefined, false && i >= 0));
    const p = this.pickOverload(m.procs, call, argTys, callExpr ?? r, `'${m.procs[0].name}'`);
    if (!p) return UNKNOWN;
    return p.ret ? this.typeOf(p.ret, m.owner, true) : T_VOID;
  }

  ownerOf(p: ProcDecl): ClassInfo | undefined { return p.owner ? this.ix.declInfo.get(p.owner) : undefined; }

  pickOverload(procs: ProcDecl[], args: Expr[], argTys: Ty[], r: Range, what: string): ProcDecl | undefined {
    const byCount = procs.filter(p => p.params.length === args.length);
    if (!byCount.length) {
      const counts = [...new Set(procs.map(p => p.params.length))].sort();
      this.d(r, `${what} takes ${counts.join(' or ')} argument(s), not ${args.length}`, 'error', undefined, 'arity');
      return undefined;
    }
    const ok = byCount.filter(p => p.params.every((prm, i) => this.compatible(this.typeOf(prm.type, this.ownerOf(p), true), argTys[i])));
    const chosen = ok[0] ?? byCount[0];
    if (!ok.length && this.o.typeChecks) {
      // report the first mismatching argument of the only candidate
      if (byCount.length === 1) {
        const p = byCount[0];
        p.params.forEach((prm, i) => { const pt = this.typeOf(prm.type, this.ownerOf(p), true); if (!this.compatible(pt, argTys[i])) this.te(args[i], `Argument ${i + 1} of ${what}: expected ${tyStr(pt)}, got ${tyStr(argTys[i])}`); });
      } else this.te(r, `No overload of ${what} matches the argument types (${argTys.map(tyStr).join(', ')})`);
    }
    // ref params need an lvalue
    chosen.params.forEach((prm, i) => {
      if (prm.isRef && args[i]) {
        const a = args[i].kind === 'paren' ? (args[i] as any).inner : args[i];
        if (a.kind === 'name') { const v = this.lookupLocal(a.name); if (v) v.written = true; }
      }
    });
    return chosen;
  }

  memberExpr(e: Expr & { kind: 'member' }, call: Expr[] | null, callExpr?: Expr): Ty {
    const ot = this.expr(e.obj);
    const name = e.name;
    const r = e.nameRange;
    this.sites.push({ start: e.obj.end, end: r.end, ty: ot });
    if (!name) { if (call) for (const a of call) this.expr(a); return UNKNOWN; }
    const doNative = (cls: string, isStatic: boolean) => this.nativeMember(cls, name, r, isStatic, call);
    const scriptMember = (ci: ClassInfo, isStatic: boolean): Ty => {
      const m = this.findMember(ci, name);
      if (m) {
        if (call || m.kind !== 'procs') return this.useMember(m, r, call, callExpr, false);
        return this.useMember(m, r, null, callExpr, false);
      }
      const nr = this.nativeRoot(ci);
      if (nr) return doNative(nr, isStatic);
      if (call) for (const a of call) this.expr(a);
      this.d(r, `'${ci.qname}' has no member '${name}'`, 'error', undefined, 'member');
      return UNKNOWN;
    };
    switch (ot.k) {
      case 'classref': {
        if (!ot.native) return scriptMember(this.prog.lookupClass(this.ix, ot.n)!, true);
        // nested native class? CObj.CBlendAnimDesc
        if (!call && (this.prog.catClass(this.branch, ot.n + '.' + name))) return { k: 'classref', n: ot.n + '.' + name, native: true };
        return doNative(ot.n, true);
      }
      case 'class': {
        if (!ot.native) { const ci = this.prog.lookupClass(this.ix, ot.n); if (ci) return scriptMember(ci, false); }
        return doNative(ot.n, false);
      }
      case 'prim': return doNative(ot.n, false);
      case 'array': {
        const t = this.nativeMember('array', name, r, false, call);
        if (name === 'NewEntryRef') return ot.of;
        return t;
      }
      case 'procref': return doNative('procref', false);
      case 'ptr': {
        // 'p.X' on a pointer: the scripts use '^.' — accept but report
        this.d({ start: e.obj.end, end: r.start }, "Member access on a pointer: the scripts normally write '^.'", 'hint', undefined, 'ptrdot');
        const to = ot.to;
        if (to.k === 'class' && !to.native) { const ci = this.prog.lookupClass(this.ix, to.n); if (ci) return scriptMember(ci, false); }
        if (to.k === 'class') return doNative(to.n, false);
        if (call) for (const a of call) this.expr(a);
        return UNKNOWN;
      }
      case 'null': this.te(e.obj, 'null has no members'); if (call) for (const a of call) this.expr(a); return UNKNOWN;
      case 'procs': if (call) for (const a of call) this.expr(a); return UNKNOWN;
      case 'unknown': {
        if (ot.src && this.prog.learner) this.prog.learner.ret(this.branch, ot.src, { k: 'class', n: '?value', native: true });
        if (call) for (const a of call) this.expr(a);
        return UNKNOWN;
      }
    }
  }

  binary(e: Expr & { kind: 'binary' }): Ty {
    // 'x==null' / 'x!=null' on a local does not count as using its value (see popScope)
    if (e.op === '==' || e.op === '!=') {
      const un = (x: Expr): Expr => x.kind === 'paren' ? un(x.inner) : x;
      const l = un(e.left), r = un(e.right);
      const n = l.kind === 'null' && r.kind === 'name' ? r : r.kind === 'null' && l.kind === 'name' ? l : undefined;
      const loc = n && n.kind === 'name' ? this.lookupLocal(n.name) : undefined;
      if (loc && !loc.isParam) {
        const before = loc.read;
        const ty = this.binary0(e);
        if (!before) { loc.read = false; loc.nullChecks = (loc.nullChecks ?? 0) + 1; }
        return ty;
      }
    }
    return this.binary0(e);
  }
  binary0(e: Expr & { kind: 'binary' }): Ty {
    const logic = e.op === '&&' || e.op === '||';
    const lt = this.expr(e.left, logic ? T_BOOL : undefined);
    const rt = this.expr(e.right, logic ? T_BOOL : isUnknown(lt) || lt.k === 'class' ? undefined : lt);
    if ((e.op === '==' || e.op === '!=') && (isEmptyLit(e.left) && isStrLike(rt) || isEmptyLit(e.right) && isStrLike(lt))) this.emptyStr.push({ start: e.start, end: e.end });
    else if ((e.op === '==' || e.op === '!=') && (isEmptyLit(e.left) || isEmptyLit(e.right))) this.emptyMiss.push({ start: e.start, end: e.end, ty: tyStr(isEmptyLit(e.left) ? rt : lt) });
    if (lt.k === 'unknown' && lt.src && !isUnknown(rt) && ['==', '!=', '<', '>', '<=', '>='].includes(e.op)) this.prog.learner?.ret(this.branch, lt.src, rt);
    return this.binaryTypes(e.op, lt, rt, e);
  }

  binaryTypes(op: string, lt: Ty, rt: Ty, e: Range): Ty {
    if (isSoft(lt) || isSoft(rt)) { const r = this.binaryTypes0(op, lt, rt, e, true); return isUnknown(r) ? r : soften(r); }
    return this.binaryTypes0(op, lt, rt, e, false);
  }
  binaryTypes0(op: string, lt: Ty, rt: Ty, e: Range, quiet: boolean): Ty {
    const unk = isUnknown(lt) || isUnknown(rt) || quiet;
    const P = (t: Ty, ...n: string[]) => t.k === 'prim' && n.includes(t.n);
    switch (op) {
      case '&&': case '||':
        if (!unk && this.o.typeChecks && (!P(lt, 'bool') || !P(rt, 'bool'))) this.te(e, `'${op}' needs bool operands, not ${tyStr(lt)} and ${tyStr(rt)}`);
        return T_BOOL;
      case '==': case '!=':
        this.comparable(lt, rt, e);
        return T_BOOL;
      case '<': case '>': case '<=': case '>=':
        if (!unk && this.o.typeChecks && !((isNum(lt) || P(lt, 'char')) && (isNum(rt) || P(rt, 'char'))) && !(P(lt, 'string') && P(rt, 'string')) && lt.k !== 'class' && rt.k !== 'class')
          this.te(e, `'${op}' cannot compare ${tyStr(lt)} and ${tyStr(rt)}`);
        return T_BOOL;
      case '+':
        if (P(lt, 'string') || P(rt, 'string')) {
          if (!unk && this.o.typeChecks && !(P(lt, 'string', 'char') && P(rt, 'string', 'char'))) this.te(e, `'+' cannot join ${tyStr(lt)} and ${tyStr(rt)} (use .ToString())`);
          return T_STRING;
        }
      // fallthrough
      case '-': case '*': case '/':
        if (isUnknown(lt) || isUnknown(rt)) return isUnknown(lt) ? UNKNOWN : lt;
        if (lt.k === 'array' && P(rt, 'int')) return lt; // 'arr += n' resizes
        if (P(lt, 'char') || P(rt, 'char')) return P(lt, 'char') && P(rt, 'char') && op === '+' ? T_STRING : T_CHAR;
        if (lt.k === 'class' || rt.k === 'class') return lt.k === 'class' ? lt : rt;   // operator procs (op_Add ...) and engine types
        if (P(lt, 'point', 'rect', 'color', 'vec2') || P(rt, 'point', 'rect', 'color', 'vec2')) return lt;
        if (isNum(lt) && isNum(rt)) {
          if (!P(lt, rt.k === 'prim' ? rt.n : '') && this.o.typeChecks && !quiet) this.te(e, `'${op}' mixes ${tyStr(lt)} and ${tyStr(rt)} (use .ToReal() / .ToInt())`);
          return lt;
        }
        if (P(lt, 'vec3', 'vec2') && (P(rt, 'vec3', 'vec2') || isNum(rt))) return lt;
        if (isNum(lt) && P(rt, 'vec3', 'vec2') && op === '*') return rt;
        if (P(lt, 'color') || P(rt, 'color')) return lt;
        if (this.o.typeChecks && !quiet) this.te(e, `'${op}' cannot be used with ${tyStr(lt)} and ${tyStr(rt)}`);
        return UNKNOWN;
      case '%':
        if (!unk && this.o.typeChecks && !(P(lt, 'int') && P(rt, 'int'))) this.te(e, `'%' needs int operands, not ${tyStr(lt)} and ${tyStr(rt)}`);
        return T_INT;
      case '$': return T_VEC3;
      case '&': case '|':
        if (!unk && this.o.typeChecks && !(P(lt, 'bitset') && P(rt, 'bitset')) && !(P(lt, 'int') && P(rt, 'int'))) this.te(e, `'${op}' needs two bitsets (or two ints), not ${tyStr(lt)} and ${tyStr(rt)}`);
        return unk ? (isUnknown(lt) ? rt : lt) : lt;
      case '<<': case '>>':
        return isUnknown(lt) ? UNKNOWN : lt;
    }
    return UNKNOWN;
  }

  comparable(lt: Ty, rt: Ty, e: Range) {
    if (!this.o.typeChecks || isUnknown(lt) || isUnknown(rt) || isSoft(lt) || isSoft(rt)) return;
    if (lt.k === 'class' || rt.k === 'class') return; // op_Equal procs / engine types
    if (this.compatible(lt, rt) || this.compatible(rt, lt)) return;
    if (isNum(lt) && isNum(rt)) { this.te(e, `Comparing ${tyStr(lt)} with ${tyStr(rt)} (use .ToReal() / .ToInt())`); return; }
    this.te(e, `Cannot compare ${tyStr(lt)} with ${tyStr(rt)}`);
  }

  assignable(target: Ty, src: Ty, e: Range, what: string) {
    if (!this.o.typeChecks) return;
    if (this.compatible(target, src)) return;
    this.te(e, `Cannot ${what}: expected ${tyStr(target)}, got ${tyStr(src)}`);
  }

  // can a value of type 'src' be used where 'dst' is expected?
  compatible(dst: Ty, src: Ty): boolean {
    if (isUnknown(dst) || isUnknown(src) || isSoft(dst) || isSoft(src)) return true;
    if (dst.k === 'array' && src.k === 'prim' && src.n === 'int') return true; // 'arr = N' sets the size
    if (dst.k === 'class' && !dst.native) { const ci = this.prog.lookupClass(this.ix, dst.n); if (ci && this.findMember(ci, 'op_Assign')) return true; }
    if (src.k === 'null') return dst.k === 'ptr' || dst.k === 'procref' || dst.k === 'class' && dst.native;
    if (dst.k === 'prim' && src.k === 'prim') {
      if (dst.n === src.n) return true;
      if (dst.n === 'real' && src.n === 'int') return false;
      if ((dst.n === 'string' || dst.n === 'int') && src.n === 'char') return true;
      if (dst.n === 'char' && src.n === 'int') return true;
      if (['vec3', 'vec2', 'color', 'point', 'rect'].includes(dst.n) && ['vec3', 'vec2', 'color', 'point', 'rect'].includes(src.n)) return true;
      return false;
    }
    if (dst.k === 'ptr' && src.k === 'ptr') return this.compatible(dst.to, src.to) || this.isBase(dst.to, src.to) || isVoidish(dst.to) || isVoidish(src.to);
    if (dst.k === 'class' && src.k === 'class') return dst.n === src.n || this.isBase(dst, src) || dst.native || src.native && !this.prog.lookupClass(this.ix, dst.n);
    if (dst.k === 'array' && src.k === 'array') return this.compatible(dst.of, src.of) && this.compatible(src.of, dst.of);
    if (dst.k === 'procref' && (src.k === 'procs' || src.k === 'procref')) return true;
    if (dst.k === 'class' && dst.native) return src.k !== 'prim' || true; // engine classes convert (CObjHndl <- ^CGameObj, CGameTime ...)
    if (src.k === 'class' && src.native && dst.k !== 'ptr') return true;
    if (dst.k === 'class' && src.k === 'prim') return false;
    return false;
  }
  isBase(base: Ty, derived: Ty): boolean {
    if (base.k !== 'class' || derived.k !== 'class') return false;
    if (base.native || derived.native) return true; // engine hierarchy unknown
    let c = this.prog.lookupClass(this.ix, derived.n);
    while (c) { if (c.qname === base.n) return true; if (!c.base && c.nativeBase) return false; c = c.base; }
    return false;
  }
}

function isVoidish(t: Ty) { return t.k === 'prim' && t.n === 'void'; }
function sameClass(a: Ty, b: Ty) { return a.k === 'class' && b.k === 'class'; }
function litTy(l: string): Ty {
  switch (l) { case 'int': return T_INT; case 'real': return T_REAL; case 'bool': return T_BOOL; case 'string': return T_STRING; case 'char': return T_CHAR; case 'bitset': return T_BITSET; }
  return UNKNOWN;
}
function containsContinue(stmts: Stmt[]): boolean {
  for (const s of stmts) {
    switch (s.kind) {
      case 'continue': return true;
      case 'if': if (s.branches.some(b => containsContinue(b.body)) || (s.elseBody && containsContinue(s.elseBody))) return true; break;
      case 'block': if (containsContinue(s.body)) return true; break;
      case 'switch': if (s.cases.some(c => containsContinue(c.body))) return true; break;
    }
  }
  return false;
}
function containsBreak(stmts: Stmt[]): boolean {
  // a 'break' that leaves this loop (not one in a nested loop)
  for (const s of stmts) {
    switch (s.kind) {
      case 'break': return true;
      case 'if': if (s.branches.some(b => containsBreak(b.body)) || (s.elseBody && containsBreak(s.elseBody))) return true; break;
      case 'block': if (containsBreak(s.body)) return true; break;
      case 'switch': if (s.cases.some(c => containsBreak(c.body))) return true; break;
    }
  }
  return false;
}
function shortPath(p: string) { const q = p.replace(/\\/g, '/'); const i = q.search(/\/[^/]+\/(leveled\/)?scripts\//i); return i >= 0 ? q.slice(i + 1) : q; }
void BUILTIN_ALIASES;

// the type letters of the naming convention ('apx' for array ^CFoo, 'pas' for ^array string ...); first = preferred
function typeCodes(t: TypeRef): string[] {
  const base: Record<string, string[]> = { int: ['i'], real: ['f'], bool: ['b'], string: ['s'], vec3: ['v'], vec2: ['v'], bitset: ['dw'], char: ['c'], Quat: ['q'] };
  const last = t.name.split('.').pop()!;
  const b = base[t.name] ?? (t.name === 'mat4' ? ['m', 'x'] : t.name === 'CStringArray' ? ['as'] : t.name === 'SHWND' ? ['h'] : /^CHash/.test(last) || /Handle$/.test(last) ? ['h', 'x'] : /Ptr$/.test(last) ? ['px', 'x'] : ['x']);
  const pre = t.prefix.replace(/\s+/g, '');
  let code = '';
  if (t.isArray) {
    const ai = pre.indexOf('array');
    const before = ai >= 0 ? (pre.slice(0, ai).match(/\^/g) || []).length : 0;
    const after = t.ptr - before;
    code = 'p'.repeat(before) + 'a' + 'p'.repeat(Math.max(0, after));
  } else code = 'p'.repeat(t.ptr);
  const out = b.map(x => code + x);
  if (!t.isArray && t.ptr === 0 && t.name === 'int') out.push('ij', 'ik', 'il', 'j', 'k', 'l');   // loop counters i, j, k, l (iC, jC, ijC ...)
  return out;
}

// '""' (also in parentheses)
function isEmptyLit(e: Expr): boolean { while (e.kind === 'paren') e = e.inner; return e.kind === 'lit' && e.litType === 'string' && e.text === '""'; }
// a real string (not a guessed / unknown type)
function isStr(t: Ty): boolean { return t.k === 'prim' && t.n === 'string' && !isSoft(t); }
// for the '== ""' -> IsEmpty() hint: soft strings count too (natives seen only a few times, e.g. GetAttrib)
function isStrLike(t: Ty): boolean { return t.k === 'prim' && t.n === 'string'; }

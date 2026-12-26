// USL language server: workspace index, diagnostics, completion, hover, go to definition, signature help, symbols.
import {
  createConnection, ProposedFeatures, TextDocuments, TextDocumentSyncKind, InitializeParams, DiagnosticSeverity, Diagnostic,
  CompletionItem, CompletionItemKind, MarkupKind, Location, SymbolKind, DocumentSymbol, SignatureHelp, SignatureInformation,
  DiagnosticTag, FileChangeType, InsertTextFormat, ResponseError, TextEdit, WorkspaceEdit,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import * as fs from 'fs';
import * as path from 'path';
import { URI } from './uri';
import { Program, CheckOptions, DEFAULT_OPTIONS, CheckResult, ClassInfo, CatMember, SymRef, Diag, Catalog, Branch } from '../core/analyzer';
import { ProcDecl, VarDecl, Param, ClassDecl } from '../core/ast';
import { Ty, tyStr, PRIM_NAMES } from '../core/types';
import { KEYWORDS } from '../core/lexer';
import { EngineConsts, mergeEngineConstants, findEngineConst, engineConstDoc } from '../core/engineConsts';
import { computeAllLoadOrders, findDataDir, LoadOrder } from '../core/mods';
import { applyEdits, defaultValueText, diffEdit, Edit, formatEdits, isDefaultValue, mapBack, simplifyEdits, unusedVariableEdits } from '../core/fixes';
import { parse } from '../core/parser';
import { CodeAction, CodeActionKind } from 'vscode-languageserver/node';

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

const natives = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'natives.json'), 'utf8')) as { catalog: Catalog; exe: Record<string, string[]> };
const engineConsts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'engine_constants.json'), 'utf8')) as EngineConsts;
mergeEngineConstants(natives.catalog, engineConsts);
const prog = new Program(natives.catalog, natives.exe);
// AI engine classes: signatures (with parameter names) and descriptions from PWServer.exe (data/ai_engine.json)
interface AiSig { static: boolean; ret: string; params: [string, string][]; }
interface AiMember { doc: string; sigs: AiSig[]; }
interface AiClass { doc: string; base?: string; members: Record<string, AiMember>; }
const aiEngine: { classes: Record<string, AiClass> } = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'ai_engine.json'), 'utf8')); } catch { return { classes: {} }; } })();
function aiMember(cls: string, name: string): { cls: string; m: AiMember } | undefined {
  let c: string | undefined = cls;
  for (let n = 0; c && n < 6; c = aiEngine.classes[c]?.base, n++) { const m = aiEngine.classes[c]?.members[name]; if (m) return { cls: c, m }; }
  return undefined;
}
const aiSigText = (cls: string, name: string, s: AiSig) => `${s.static ? 'static ' : ''}${s.ret} ${cls}.${name}(${s.params.map(([n, t]) => `${t} ${n}`).join(', ')})`;
const AI_SRC = '*Engine member: signature and description from PWServer.exe ("(exe)": behaviour read from the code)*';

interface Settings extends CheckOptions { gameScriptFolders: string[]; modLoadOrder: boolean; mods: string[]; unusedCalls: 'keep' | 'remove'; innerSpaces: 'keep' | 'collapse'; alignMembers: boolean; operatorSpaces: boolean; keywordSpaces: 'around' | 'outside' | 'off'; returnParens: boolean; boolCompares: boolean; emptyStrings: boolean; commaSpaces: boolean; defaultInits: boolean; constructorDefaults: boolean; emptyStringsInComments: boolean; statementSpaces: boolean; commentCode: boolean; emptyConstructors: boolean; }
let settings: Settings = { ...DEFAULT_OPTIONS, gameScriptFolders: [], modLoadOrder: true, mods: [], unusedCalls: 'keep', innerSpaces: 'keep', alignMembers: true, operatorSpaces: true, keywordSpaces: 'around', returnParens: true, boolCompares: true, emptyStrings: true, commaSpaces: true, defaultInits: true, constructorDefaults: true, emptyStringsInComments: true, statementSpaces: true, commentCode: true, emptyConstructors: true };
let loadOrder: LoadOrder | undefined;
let workspaceFolders: string[] = [];
const cache = new Map<string, { version: number; res: CheckResult }>();
let indexed = false;

connection.onInitialize((params: InitializeParams) => {
  workspaceFolders = (params.workspaceFolders ?? []).map(f => URI.toPath(f.uri));
  if (!workspaceFolders.length && params.rootUri) workspaceFolders = [URI.toPath(params.rootUri)];
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: { triggerCharacters: ['.', '^', '<'], resolveProvider: false },
      hoverProvider: true,
      definitionProvider: true,
      referencesProvider: true,
      renameProvider: { prepareProvider: true },
      documentSymbolProvider: true,
      workspaceSymbolProvider: true,
      signatureHelpProvider: { triggerCharacters: ['(', ','] },
      codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.Source] },
      documentFormattingProvider: true,
    },
  };
});

connection.onInitialized(async () => {
  await loadSettings();
  indexAll();
});

connection.onDidChangeConfiguration(async () => { await loadSettings(); indexAll(); });

async function loadSettings() {
  try {
    const c = await connection.workspace.getConfiguration('usl');
    settings = {
      unknownNativeMembers: c?.unknownNativeMembers ?? 'hint',
      namingPrefixes: c?.namingPrefixes ?? 'warning',
      unusedVariables: c?.unusedVariables ?? true,
      nullCheckOnlyVariables: c?.nullCheckOnlyVariables ?? true,
      unusedParameters: c?.unusedParameters ?? false,
      deadCode: c?.deadCode ?? true,
      typeChecks: c?.typeChecks ?? true,
      scriptBranch: c?.scriptBranch ?? 'auto',
      gameScriptFolders: Array.isArray(c?.gameScriptFolders) ? c.gameScriptFolders : [],
      modLoadOrder: c?.modLoadOrder ?? true,
      mods: Array.isArray(c?.mods) ? c.mods.filter((x: unknown) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()) : [],
      unusedCalls: c?.removeUnusedVariables?.calls === 'remove' ? 'remove' : 'keep',
      innerSpaces: c?.format?.innerSpaces === 'collapse' ? 'collapse' : 'keep',
      alignMembers: c?.format?.alignMembers ?? true,
      operatorSpaces: c?.format?.operatorSpaces ?? true,
      keywordSpaces: ['around', 'outside', 'off'].includes(c?.format?.keywordSpaces) ? c.format.keywordSpaces : 'around',
      returnParens: c?.format?.simplify?.returnParens ?? true,
      boolCompares: c?.format?.simplify?.boolCompares ?? true,
      emptyStrings: c?.format?.simplify?.emptyStrings ?? true,
      commaSpaces: c?.format?.commaSpaces ?? true,
      defaultInits: c?.format?.simplify?.defaultInits ?? true,
      constructorDefaults: c?.format?.simplify?.constructorDefaults ?? true,
      emptyStringsInComments: c?.format?.simplify?.emptyStringsInComments ?? true,
      statementSpaces: c?.format?.statementSpaces ?? true,
      commentCode: c?.format?.commentCode ?? true,
      emptyConstructors: c?.format?.simplify?.emptyConstructors ?? true,
    };
  } catch { /* client without configuration support */ }
}

function readUsl(file: string): string {
  const buf = fs.readFileSync(file);
  // the game's scripts are cp1252; some MIRAGE files are UTF-8
  const s = buf.toString('utf8');
  return s.includes('\ufffd') ? buf.toString('latin1') : s.replace(/^\ufeff/, '');
}

function walk(dir: string, out: string[], depth = 0) {
  if (depth > 12) return;
  let ents: fs.Dirent[];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out, depth + 1);
    else if (e.name.toLowerCase().endsWith('.usl')) out.push(p);
  }
}

function indexAll() {
  for (const uri of [...prog.files.keys()]) if (!documents.get(uri)) prog.removeFile(uri);
  const t0 = Date.now(); let n = 0;
  for (const folder of workspaceFolders) {
    const files: string[] = []; walk(folder, files);
    for (const f of files) {
      const uri = URI.fromPath(f);
      if (documents.get(uri)) continue;
      try { prog.setFile(uri, f, readUsl(f), settings.scriptBranch); n++; } catch { /* unreadable */ }
    }
  }
  for (const folder of settings.gameScriptFolders) {
    const files: string[] = []; walk(folder, files);
    for (const f of files) { try { prog.setFile('lib:' + URI.fromPath(f), f, readUsl(f), settings.scriptBranch, true); n++; } catch { /* */ } }
  }
  for (const d of documents.all()) prog.setFile(d.uri, URI.toPath(d.uri), d.getText(), settings.scriptBranch);
  n += applyLoadOrder();
  indexed = true;
  cache.clear();
  connection.console.log(`USL: indexed ${n} files in ${Date.now() - t0} ms`);
  for (const d of documents.all()) schedule(d.uri, 0);
}

// the game's load order (Data/Info/*.info + the script lists); returns the number of extra files read
function applyLoadOrder(): number {
  loadOrder = undefined;
  prog.setLoadOrders([]);
  if (!settings.modLoadOrder) return 0;
  const libData = settings.gameScriptFolders.map(f => path.resolve(f)).filter(f => /^scripts$/i.test(path.basename(f))).map(f => path.dirname(path.dirname(f)));
  const dataDir = findDataDir([...workspaceFolders, ...libData]);
  if (!dataDir) { connection.console.log('USL: no Data/Info folder with .info files found; mod load order is off'); return 0; }
  let n = 0;
  try {
    const all = computeAllLoadOrders(dataDir, libData.filter(d => path.resolve(d) !== path.resolve(dataDir)), settings.mods.length ? settings.mods : undefined);
    loadOrder = all.main;
    const known = new Set([...prog.files.values()].map(f => f.path.replace(/\\/g, '/').toLowerCase()));
    for (const lo of [all.main, ...all.others]) for (const u of lo.units) for (const f of u.files) {
      if (known.has(f.replace(/\\/g, '/').toLowerCase())) continue;
      try { prog.setFile('lib:' + URI.fromPath(f), f, readUsl(f), settings.scriptBranch, true); n++; known.add(f.replace(/\\/g, '/').toLowerCase()); } catch { /* */ }
    }
    prog.setLoadOrders([{ units: all.main.units, dirs: all.main.modDirs, replaced: all.main.replaced }, ...all.others.map(o => ({ units: o.units, dirs: o.ownDirs, replaced: o.replaced }))]);
    connection.console.log(`USL: load order from ${dataDir}: ${loadOrder.active.map(m => m.id).join(' > ') || '(Base only)'} > Base; ` +
      loadOrder.units.map(u => `${u.name} ${u.files.length} files` + (u.missing.length ? ` (${u.missing.length} listed files not found: ${u.missing.slice(0, 5).join(', ')})` : '')).join('; '));
    for (const note of loadOrder.notes) connection.console.warn('USL: ' + note);
  } catch (e) { connection.console.error('USL: reading the mod load order failed: ' + e); loadOrder = undefined; prog.setLoadOrders([]); }
  return n;
}

connection.onRequest('usl/mods', () => {
  if (!loadOrder) return { available: [], active: [], dataDir: '' };
  return {
    dataDir: loadOrder.dataDir,
    available: loadOrder.available.map(m => ({ id: m.id, info: m.info, version: m.version, type: m.type, priority: m.priority, requires: m.requires, excludes: m.excludes })),
    active: loadOrder.active.map(m => m.id),
    units: loadOrder.units.map(u => ({ name: u.name, ini: u.ini, files: u.files.length, missing: u.missing })),
    notes: loadOrder.notes,
  };
});
connection.onRequest('usl/reindex', () => { indexAll(); });

// ------------------------------------------------------------ diagnostics
const timers = new Map<string, NodeJS.Timeout>();
function schedule(uri: string, delay = 250) {
  const t = timers.get(uri); if (t) clearTimeout(t);
  timers.set(uri, setTimeout(() => { timers.delete(uri); publish(uri); }, delay));
}

function checked(uri: string): CheckResult | undefined {
  const doc = documents.get(uri);
  const f = prog.files.get(uri);
  if (!f) return undefined;
  const v = doc?.version ?? -1;
  const c = cache.get(uri);
  if (c && c.version === v) return c.res;
  const res = prog.check(uri, settings);
  cache.set(uri, { version: v, res });
  return res;
}

function toDiag(doc: TextDocument | { positionAt(o: number): any }, d: Diag): Diagnostic {
  const sev = d.severity === 'error' ? DiagnosticSeverity.Error : d.severity === 'warning' ? DiagnosticSeverity.Warning : d.severity === 'info' ? DiagnosticSeverity.Information : DiagnosticSeverity.Hint;
  const tags = d.tags?.map(t => t === 'unnecessary' ? DiagnosticTag.Unnecessary : DiagnosticTag.Deprecated);
  return { range: { start: doc.positionAt(d.start), end: doc.positionAt(d.end) }, message: d.message, severity: sev, tags, source: 'usl', code: d.code };
}

function publish(uri: string) {
  if (!indexed) return;
  const doc = documents.get(uri);
  const res = checked(uri);
  if (!res) return;
  const td = doc ?? TextDocument.create(uri, 'usl', 0, res.file!.text);
  connection.sendDiagnostics({ uri, diagnostics: res.diags.map(d => toDiag(td, d)) });
}

documents.onDidOpen(e => { prog.setFile(e.document.uri, URI.toPath(e.document.uri), e.document.getText(), settings.scriptBranch); cache.clear(); schedule(e.document.uri, 0); });
documents.onDidChangeContent(e => {
  prog.setFile(e.document.uri, URI.toPath(e.document.uri), e.document.getText(), settings.scriptBranch);
  cache.clear();
  schedule(e.document.uri);
  // other open files of the same scripts may depend on the changed classes
  for (const d of documents.all()) if (d.uri !== e.document.uri) schedule(d.uri, 1200);
});
documents.onDidClose(e => {
  const p = URI.toPath(e.document.uri);
  if (fs.existsSync(p)) prog.setFile(e.document.uri, p, readUsl(p), settings.scriptBranch); else prog.removeFile(e.document.uri);
  cache.clear();
  if (!allChecked) connection.sendDiagnostics({ uri: e.document.uri, diagnostics: [] });
});

let reindexTimer: NodeJS.Timeout | undefined;
connection.onDidChangeWatchedFiles(ch => {
  // a changed .info or script list (.ini): the load order may change
  if (ch.changes.some(c => /\.(info|ini)$/i.test(c.uri))) { if (reindexTimer) clearTimeout(reindexTimer); reindexTimer = setTimeout(() => indexAll(), 500); }
  for (const c of ch.changes) {
    if (!/\.usl$/i.test(c.uri)) continue;
    if (documents.get(c.uri)) continue;
    const p = URI.toPath(c.uri);
    if (c.type === FileChangeType.Deleted) prog.removeFile(c.uri);
    else { try { prog.setFile(c.uri, p, readUsl(p), settings.scriptBranch); } catch { /* */ } }
  }
  cache.clear();
  for (const d of documents.all()) schedule(d.uri, 300);
});

let allChecked = false;
connection.onRequest('usl/checkAll', () => {
  allChecked = true;
  let n = 0; const counts = { error: 0, warning: 0 };
  for (const [uri, f] of prog.files) {
    if (f.lib) continue;
    const res = prog.check(uri, settings);
    const td = TextDocument.create(uri, 'usl', 0, f.text);
    connection.sendDiagnostics({ uri, diagnostics: res.diags.map(d => toDiag(td, d)) });
    for (const d of res.diags) if (d.severity === 'error') counts.error++; else if (d.severity === 'warning') counts.warning++;
    n++;
  }
  return { files: n, ...counts };
});
connection.onRequest('usl/clearAll', () => {
  allChecked = false;
  for (const [uri, f] of prog.files) if (!f.lib && !documents.get(uri)) connection.sendDiagnostics({ uri, diagnostics: [] });
});

// ------------------------------------------------------------ helpers
function refAt(res: CheckResult, off: number): SymRef | undefined {
  let best: SymRef | undefined;
  for (const r of res.refs) if (r.start <= off && off <= r.end && (!best || r.end - r.start < best.end - best.start)) best = r;
  return best;
}
function fileOfDecl(ci: ClassInfo): { uri: string; text: string } { const f = ci.file; return { uri: f.uri.replace(/^lib:/, ''), text: f.text }; }
function locOf(uri: string, text: string, start: number, end: number): Location {
  const td = documents.get(uri) ?? TextDocument.create(uri, 'usl', 0, text);
  return { uri, range: { start: td.positionAt(start), end: td.positionAt(end) } };
}
function typeText(t: { prefix: string; name: string; args: any[] } | null | undefined): string {
  if (!t) return 'void';
  return t.prefix + t.name + (t.args.length ? '<' + t.args.map(typeText).join(',') + '>' : '');
}
function procSig(p: ProcDecl, owner?: string): string {
  const mods = (p.mods.isExport ? 'export ' : '') + (p.mods.isStatic ? 'static ' : '');
  const params = p.params.map(x => (x.isRef ? 'ref ' : '') + typeText(x.type) + ' ' + x.name).join(', ');
  if (p.procKind !== 'proc') return `${owner ?? ''}.${p.procKind}(${params})`;
  return `${mods}proc ${p.returnsRef ? 'ref ' : ''}${typeText(p.ret)} ${owner ? owner + '.' : ''}${p.name}(${params})`;
}
function varSig(d: VarDecl | Param, owner?: string): string {
  if (d.kind === 'param') return `(parameter) ${d.isRef ? 'ref ' : ''}${typeText(d.type)} ${d.name}`;
  const mods = (d.mods.isExport ? 'export ' : '') + (d.mods.isStatic ? 'static ' : '');
  return `${mods}${d.isConst ? 'const' : 'var'} ${typeText(d.type)} ${owner ? owner + '.' : ''}${d.name}`;
}
function nativeSig(cls: string, name: string, m: CatMember): string[] {
  if (m.kind === 'field') return [`${m.static ? 'static ' : ''}${m.ret ?? '?'} ${cls}.${name}`];
  const ar = m.arities.length ? m.arities : [0];
  return ar.map(a => {
    const ps = m.params?.[a] ?? Array(a).fill('?');
    return `${m.static ? 'static ' : ''}${(m.retBy?.[a] ?? m.ret) ?? '?'} ${cls}.${name}(${ps.map(x => x === '?' ? '…' : x).join(', ')})`;
  });
}
function leadingComment(text: string, start: number): string {
  // '//' lines directly above a declaration
  const before = text.slice(0, start).split('\n'); before.pop();
  const out: string[] = [];
  while (before.length) { const l = before.pop()!.trim(); if (l.startsWith('//')) out.unshift(l.replace(/^\/\/+\s?/, '')); else break; }
  return out.join('\n');
}

// ------------------------------------------------------------ hover
connection.onHover(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return null;
  const res = checked(doc.uri); if (!res) return null;
  const off = doc.offsetAt(p.position);
  const r = refAt(res, off); if (!r) return null;
  let code = ''; let doc2 = '';
  const d = r.def;
  switch (d.kind) {
    case 'class': code = `class ${d.ci.qname}${d.ci.decl.base ? ' inherit ' + d.ci.decl.base.name : ''}`; doc2 = leadingComment(d.ci.file.text, d.ci.decl.start) + `\n\n*${relPath(d.ci.file.path)}*`; break;
    case 'field': code = varSig(d.decl, d.owner.qname); doc2 = leadingComment(d.owner.file.text, d.decl.start); if (!d.decl.isConst && r.start === d.decl.nameRange.start) doc2 = (doc2 ? doc2 + '\n\n' : '') + defaultValueDoc(d.decl, d.owner.file.text); break;
    case 'procs': {
      code = d.procs.map(x => procSig(x, d.owner.qname)).join('\n'); doc2 = leadingComment(d.owner.file.text, d.procs[0].start);
      // a script override of an AI engine method (Think, EvtTimeOut …): show what the engine does with it
      let nb: string | undefined; for (let c: any = d.owner; c && !nb; c = c.base) nb = c.nativeBase; const a = nb ? aiMember(nb, d.procs[0].name) : undefined;
      if (a) doc2 += `\n\n---\nOverrides the engine method **${a.cls}.${d.procs[0].name}**: ${a.m.doc}`;
      break;
    }
    case 'local': code = d.decl.kind === 'param' ? varSig(d.decl) : `(local) ${varSig(d.decl)}`; if (d.decl.kind !== 'param' && r.start === d.decl.nameRange.start) doc2 = defaultValueDoc(d.decl, doc.getText()); break;
    case 'native':
      { const a = d.member ? aiMember(d.cls, d.member) : undefined;
        const ec = d.member ? findEngineConst(engineConsts, d.cls, d.member) : undefined;
        if (ec) { const x = engineConstDoc(ec.cls, d.member!, ec.c); code = x.code; doc2 = x.doc; }
        else if (a) { code = a.m.sigs.map(s => aiSigText(a.cls, d.member!, s)).join('\n'); doc2 = `${a.m.doc}\n\n${AI_SRC}` + (d.info ? ` · used ${d.info.n}× in the scripts` : ''); }
        else if (d.member && d.info) { code = nativeSig(d.cls, d.member, d.info).join('\n'); doc2 = `Engine member (from how the scripts use it: ${d.info.n}×)`; }
        else { code = `class ${d.cls}`; doc2 = aiEngine.classes[d.cls]?.doc || 'Engine class'; } }
      break;
  }
  return { contents: { kind: MarkupKind.Markdown, value: '```usl\n' + code + '\n```' + (doc2.trim() ? '\n' + doc2.trim() : '') } };
});
// hover on a declaration: the value the declaration gives without an initializer (checked in PWClient: the compiler puts a
// "create local" instruction where the declaration is, so a declaration in a loop starts with this value on every pass)
function defaultValueDoc(v: VarDecl, text: string): string {
  const dv = defaultValueText(v.type);
  if (!dv) return '';
  let s = `Default value: ${dv}`;
  if (v.init) s += isDefaultValue(v.type, v.init) ? ` — the initializer \`${text.slice(v.init.start, v.init.end)}\` is the same (Format removes it)` : ` — here initialized with \`${text.slice(v.init.start, v.init.end).slice(0, 80)}\``;
  else if (!v.isMember) s += ' (inside a loop: again on every pass, the declaration makes a new value each time it runs)';
  return s;
}
function relPath(p: string) { const i = p.replace(/\\/g, '/').search(/\/(Scripts|leveled)\//i); return i >= 0 ? p.slice(i + 1) : path.basename(p); }

// ------------------------------------------------------------ definition / references
connection.onDefinition(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return null;
  const res = checked(doc.uri); if (!res) return null;
  const r = refAt(res, doc.offsetAt(p.position)); if (!r) return null;
  const d = r.def;
  switch (d.kind) {
    case 'class': { const f = fileOfDecl(d.ci); return locOf(f.uri, f.text, d.ci.decl.nameRange.start, d.ci.decl.nameRange.end); }
    case 'field': { const f = fileOfDecl(d.owner); return locOf(f.uri, f.text, d.decl.nameRange.start, d.decl.nameRange.end); }
    case 'procs': { const f = fileOfDecl(d.owner); return d.procs.filter(x => x.owner === d.owner.decl).map(x => locOf(f.uri, f.text, x.nameRange.start, x.nameRange.end)); }
    case 'local': return locOf(doc.uri, doc.getText(), d.decl.nameRange.start, d.decl.nameRange.end);
  }
  return null;
});

// all occurrences (declarations included) of the symbol r.def, in the workspace files (not the game's library files)
function findRefs(docUri: string, res: CheckResult, def: SymRef['def']): { uri: string; text: string; start: number; end: number }[] {
  const same = (a: SymRef['def'], b: SymRef['def']) => {
    if (a.kind !== b.kind) return false;
    switch (a.kind) {
      case 'class': return a.ci === (b as any).ci;
      case 'field': return a.decl === (b as any).decl;
      case 'procs': return a.procs[0].name === (b as any).procs[0].name && (a.owner === (b as any).owner || inherits(a.owner, (b as any).owner) || inherits((b as any).owner, a.owner));
      case 'local': return a.decl === (b as any).decl;
      case 'native': return a.cls === (b as any).cls && a.member === (b as any).member;
    }
  };
  const out: { uri: string; text: string; start: number; end: number }[] = [];
  const seen = new Set<string>();
  const uris = def.kind === 'local' ? [docUri] : [...prog.files.keys()].filter(u => !u.startsWith('lib:'));
  for (const u of uris) {
    const f = prog.files.get(u)!;
    if (def.kind !== 'local') { const nm = symName(def); if (!f.text.includes(nm)) continue; }
    const rr = u === docUri ? res : prog.check(u, settings);
    for (const x of rr.refs) if (same(x.def, def)) { const k = u + ':' + x.start; if (!seen.has(k)) { seen.add(k); out.push({ uri: u, text: f.text, start: x.start, end: x.end }); } }
  }
  return out;
}
function symName(d: SymRef['def']): string {
  switch (d.kind) {
    case 'class': return d.ci.name;
    case 'native': return d.member ?? d.cls;
    case 'field': return d.decl.name;
    case 'procs': return d.procs[0].name;
    case 'local': return d.decl.name;
  }
}

connection.onReferences(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return [];
  const res = checked(doc.uri); if (!res) return [];
  const r = refAt(res, doc.offsetAt(p.position)); if (!r) return [];
  return findRefs(doc.uri, res, r.def).map(x => locOf(x.uri, x.text, x.start, x.end));
});

// ------------------------------------------------------------ rename
// Returns why the symbol can't be renamed, or undefined.
function renameBlocker(res: CheckResult, r: SymRef): string | undefined {
  const d = r.def;
  const branch = res.file!.branch;
  if (d.kind === 'native') return 'Engine classes and members can\'t be renamed: their names are defined in the exe.';
  const owner = d.kind === 'class' ? d.ci : d.kind === 'local' ? undefined : d.owner;
  if (owner && owner.file.lib) return `'${symName(d)}' is declared in the game's own scripts (usl.gameScriptFolders). Renaming it would need changes to the game's files.`;
  if (d.kind === 'procs') {
    const name = d.procs[0].name;
    for (let b = owner!.base; b; b = b.base) if (b.procs.has(name) && b.file.lib) return `'${name}' overrides a procedure of the game's scripts (${b.qname}); renaming it would break the override.`;
    let root: ClassInfo = owner!; while (root.base) root = root.base;
    if (root.nativeBase && prog.nativeNames(branch).has(name)) return `'${name}' has the name of an engine method and ${owner!.qname} derives from the engine class ${root.nativeBase}: the engine may call it by this name, so it can't be renamed.`;
  }
  return undefined;
}

connection.onPrepareRename(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return null;
  const res = checked(doc.uri); if (!res) return null;
  const r = refAt(res, doc.offsetAt(p.position));
  if (!r) throw new ResponseError(0, 'Nothing to rename here: put the cursor on a class, member, procedure or variable name.');
  const why = renameBlocker(res, r); if (why) throw new ResponseError(0, why);
  return { range: { start: doc.positionAt(r.start), end: doc.positionAt(r.end) }, placeholder: doc.getText().slice(r.start, r.end) };
});

connection.onRenameRequest(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return null;
  const res = checked(doc.uri); if (!res) return null;
  const r = refAt(res, doc.offsetAt(p.position)); if (!r) return null;
  const why = renameBlocker(res, r); if (why) throw new ResponseError(0, why);
  const nn = p.newName.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nn)) throw new ResponseError(0, `'${nn}' is not a valid name.`);
  if (KEYWORDS.has(nn) || PRIM_NAMES.has(nn)) throw new ResponseError(0, `'${nn}' is a keyword or type name.`);
  const d = r.def;
  if (nn === symName(d)) return { changes: {} };
  // name clashes
  if (d.kind === 'local') {
    const ps = res.procs.find(x => x.proc.start <= r.start && r.start <= x.proc.end);
    if (ps && ps.locals.some(l => l.decl.name === nn)) throw new ResponseError(0, `'${nn}' is already a parameter or local variable of ${ps.proc.name}.`);
    if (ps) { const ci = ps.cls; for (let c: ClassInfo | undefined = ci; c; c = c.base) if (c.fields.has(nn) || c.procs.has(nn)) throw new ResponseError(0, `'${nn}' is a member of ${c.qname}; the local would hide it.`); }
  } else if (d.kind === 'field' || d.kind === 'procs') {
    const owner = d.owner;
    for (let c: ClassInfo | undefined = owner; c; c = c.base) if (c.fields.has(nn) || c.procs.has(nn)) throw new ResponseError(0, `${c.qname} already has a member '${nn}'.`);
    for (const ci of prog.indexFor(res.file!).classes.values()) if (ci !== owner && inherits(ci, owner) && (ci.fields.has(nn) || ci.procs.has(nn))) throw new ResponseError(0, `The derived class ${ci.qname} already has a member '${nn}'.`);
  } else if (d.kind === 'class') {
    if ([...prog.indexFor(res.file!).classes.values()].some(ci => ci.name === nn && ci.outer === d.ci.outer) || prog.isNativeClassName(res.file!.branch, nn)) throw new ResponseError(0, `A class '${nn}' already exists.`);
  }
  const changes: { [uri: string]: TextEdit[] } = {};
  for (const x of findRefs(doc.uri, res, d)) {
    // only replace exact name occurrences (a ref range may cover a qualified name)
    const seg = x.text.slice(x.start, x.end);
    const old = symName(d);
    const i = seg.lastIndexOf(old); if (i < 0) continue;
    const loc = locOf(x.uri, x.text, x.start + i, x.start + i + old.length);
    (changes[x.uri] ??= []).push(TextEdit.replace(loc.range, nn));
  }
  const edit: WorkspaceEdit = { changes };
  return edit;
});
function inherits(a: ClassInfo, b: ClassInfo): boolean { for (let c: ClassInfo | undefined = a; c; c = c.base) if (c === b) return true; return false; }

// ------------------------------------------------------------ completion
const KW_ITEMS: CompletionItem[] = [...KEYWORDS].map(k => ({ label: k, kind: CompletionItemKind.Keyword }));

connection.onCompletion(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return [];
  const text = doc.getText();
  const off = doc.offsetAt(p.position);
  // inside a comment or string: nothing
  const lineStart = text.lastIndexOf('\n', off - 1) + 1;
  const line = text.slice(lineStart, off);
  if (/\/\//.test(line.replace(/"(\\.|[^"\\])*"/g, '""')) || (line.split('"').length - 1) % 2 === 1) return [];
  const m = /([A-Za-z_][A-Za-z0-9_]*)?$/.exec(line)!;
  const wordStart = off - (m[1]?.length ?? 0);
  const before = text.slice(lineStart, wordStart);
  const res = checked(doc.uri);
  if (!res) return [];
  const f = res.file!;

  // member completion: '.' or '^.' before the word
  if (/\.\s*$/.test(before)) {
    const dot = lineStart + before.lastIndexOf('.');
    let site = res.sites.find(s => s.end >= wordStart && s.start <= dot && dot <= s.end + 1 && s.start >= dot - 200);
    if (!site) site = res.sites.filter(s => s.start <= dot).sort((a, b) => b.start - a.start).find(s => text.slice(s.start, dot).trim().replace(/\^$/, '') === '');
    if (!site) return [];
    return membersOf(site.ty, f.branch, res);
  }
  // types after var / const / new / cast< / inherit / ( ref
  if (/\b(var|const|new|inherit|array|cast\s*<|ref)\s*\^?\s*$/.test(before) || /\bproc\s+(ref\s+)?$/.test(before) || /\(\s*$|,\s*$/.test(before) && isParamList(text, wordStart)) return typeItems(f.branch, res);
  if (/\bcast\s*<\s*\^?$/.test(before)) return typeItems(f.branch, res);
  // identifiers in scope
  const items: CompletionItem[] = [];
  const seen = new Set<string>();
  const add = (it: CompletionItem) => { if (!seen.has(it.label)) { seen.add(it.label); items.push(it); } };
  const ps = res.procs.find(x => x.proc.start <= off && off <= x.proc.end);
  if (ps) for (const l of ps.locals) if (l.start < off) add({ label: l.decl.name, kind: CompletionItemKind.Variable, detail: tyStr(l.ty), sortText: '0' + l.decl.name });
  const ci = ps?.cls ?? classAt(res, off);
  if (ci) for (const it of classMemberItems(ci, f.branch, false)) add({ ...it, sortText: '1' + it.label });
  for (const it of typeItems(f.branch, res)) add({ ...it, sortText: '3' + it.label });
  for (const k of KW_ITEMS) add({ ...k, sortText: '4' + k.label });
  return items;
});

function isParamList(text: string, off: number): boolean {
  // '(' of a proc declaration: 'proc <type> Name(' before it
  const ls = text.lastIndexOf('\n', off - 1) + 1;
  return /\b(proc\b[^()]*|constructor\s*)\([^()]*$/.test(text.slice(ls, off));
}

function classAt(res: CheckResult, off: number): ClassInfo | undefined {
  const f = res.file!;
  const ix = prog.indexFor(f);
  let best: ClassInfo | undefined;
  const visit = (cd: ClassDecl) => { if (cd.start <= off && off <= cd.end) { best = ix.declInfo.get(cd) ?? best; for (const m of cd.members) if (m.kind === 'class') visit(m); } };
  f.ast.classes.forEach(visit);
  return best;
}

function typeItems(branch: Branch, res: CheckResult): CompletionItem[] {
  const ix = prog.indexFor(res.file!);
  const items: CompletionItem[] = [];
  for (const p of PRIM_NAMES) items.push({ label: p, kind: CompletionItemKind.Keyword, detail: 'built-in type' });
  items.push({ label: 'procref', kind: CompletionItemKind.Keyword, insertText: 'procref<${1:void}>', insertTextFormat: InsertTextFormat.Snippet });
  for (const [q, ci] of ix.classes) if (!q.includes('.')) items.push({ label: q, kind: CompletionItemKind.Class, detail: relPath(ci.file.path) });
  const cat = new Set<string>();
  for (const b of catBranches(branch)) for (const c of Object.keys(natives.catalog.branches[b]?.classes ?? {})) if (!c.includes('.') && /^[A-Z]/.test(c) && !ix.classes.has(c)) cat.add(c);
  for (const c of cat) items.push({ label: c, kind: CompletionItemKind.Class, detail: 'engine class' });
  return items;
}
function catBranches(b: Branch): string[] { return ({ Game: ['Game'], Server: ['Server'], Ai: ['Ai', 'Server'], leveled: ['leveled', 'Game'], Other: ['Game', 'Server', 'Ai', 'leveled'] } as Record<string, string[]>)[b]; }

function classMemberItems(ci: ClassInfo, branch: Branch, staticOnly: boolean): CompletionItem[] {
  const items: CompletionItem[] = []; const seen = new Set<string>();
  for (let c: ClassInfo | undefined = ci; c; c = c.base) {
    for (const [n, d] of c.fields) if (!seen.has(n) && (!staticOnly || d.mods.isStatic || d.isConst)) { seen.add(n); items.push({ label: n, kind: d.isConst ? CompletionItemKind.Constant : CompletionItemKind.Field, detail: varSig(d, c.qname) }); }
    for (const [n, ps] of c.procs) if (!seen.has(n) && n !== 'constructor' && n !== 'destructor' && (!staticOnly || ps.some(x => x.mods.isStatic))) {
      seen.add(n);
      const p0 = ps[0];
      items.push({ label: n, kind: CompletionItemKind.Method, detail: ps.map(x => procSig(x, c!.qname)).join('\n'), insertText: p0.params.length ? `${n}($1)` : `${n}()`, insertTextFormat: InsertTextFormat.Snippet, command: p0.params.length ? { title: 'sig', command: 'editor.action.triggerParameterHints' } : undefined });
    }
    for (const [n, nc] of c.nested) if (!seen.has(n)) { seen.add(n); items.push({ label: n, kind: CompletionItemKind.Class, detail: 'class ' + nc.qname }); }
    if (!c.base && c.nativeBase) for (const it of nativeItems(c.nativeBase, branch, staticOnly)) if (!seen.has(it.label)) { seen.add(it.label); items.push(it); }
  }
  return items;
}

function nativeItems(cls: string, branch: Branch, staticOnly: boolean): CompletionItem[] {
  let cc: { members: Record<string, CatMember> } | undefined;
  for (const b of catBranches(branch)) { cc = natives.catalog.branches[b]?.classes[cls]; if (cc) break; }
  cc = cc ?? natives.catalog.builtins[cls];
  if (!cc && aiEngine.classes[cls]) cc = { members: {} };
  if (!cc) return [];
  const items: CompletionItem[] = [];
  for (const [n, m] of Object.entries(cc.members)) {
    if (staticOnly && !m.static && m.kind === 'method') continue;
    const call = m.kind === 'method';
    const hasArgs = m.arities.some(a => a > 0);
    const a = aiMember(cls, n);
    const ecf = call ? undefined : engineConsts.classes[cls]?.[n] ? { cls, c: engineConsts.classes[cls][n] } : undefined;
    const ec = ecf ? { x: engineConstDoc(ecf.cls, n, ecf.c) } : undefined;
    items.push({ label: n, kind: call ? CompletionItemKind.Method : ec || /^[A-Z0-9_]+$/.test(n) ? CompletionItemKind.Constant : CompletionItemKind.Field, detail: ec ? ec.x.code : a ? a.m.sigs.map(s => aiSigText(a.cls, n, s)).join('\n') : nativeSig(cls, n, m).join('\n'), documentation: ec ? { kind: MarkupKind.Markdown, value: ec.x.doc } : a ? { kind: MarkupKind.Markdown, value: `${a.m.doc}\n\n*used ${m.n}× in the scripts*` } : `Engine member, used ${m.n}× in the scripts`, insertText: call ? (hasArgs ? `${n}($1)` : `${n}()`) : n, insertTextFormat: InsertTextFormat.Snippet, sortText: String(1e6 - Math.min(m.n, 999999)).padStart(7, '0') + n });
  }
  // AI engine members the scripts never use (known from the exe)
  const seenN = new Set(items.map(i => i.label));
  for (let c: string | undefined = cls, k = 0; c && k < 6; c = aiEngine.classes[c]?.base, k++) for (const [n, am] of Object.entries(aiEngine.classes[c]?.members ?? {})) {
    if (seenN.has(n) || (staticOnly && !am.sigs.some(s => s.static))) continue; seenN.add(n);
    const hasArgs = am.sigs.some(s => s.params.length > 0);
    items.push({ label: n, kind: CompletionItemKind.Method, detail: am.sigs.map(s => aiSigText(c!, n, s)).join('\n'), documentation: { kind: MarkupKind.Markdown, value: `${am.doc}\n\n*not used in the scripts yet*` }, insertText: hasArgs ? `${n}($1)` : `${n}()`, insertTextFormat: InsertTextFormat.Snippet, sortText: '9999999' + n });
  }
  // nested engine classes (CObj.CBlendAnimDesc)
  for (const b of catBranches(branch)) for (const c of Object.keys(natives.catalog.branches[b]?.classes ?? {})) if (c.startsWith(cls + '.') && !c.slice(cls.length + 1).includes('.')) items.push({ label: c.slice(cls.length + 1), kind: CompletionItemKind.Class, detail: 'engine class ' + c });
  return items;
}

function membersOf(t: Ty, branch: Branch, res: CheckResult): CompletionItem[] {
  const ix = prog.indexFor(res.file!);
  const cls = (n: string, native: boolean, staticOnly: boolean): CompletionItem[] => {
    if (!native) { const ci = prog.lookupClass(ix, n); if (ci) return classMemberItems(ci, branch, staticOnly); }
    return nativeItems(n, branch, staticOnly);
  };
  switch (t.k) {
    case 'classref': return cls(t.n, t.native, true);
    case 'class': return cls(t.n, t.native, false);
    case 'ptr': return t.to.k === 'class' ? cls(t.to.n, t.to.native, false) : [];
    case 'prim': return nativeItems(t.n, branch, false);
    case 'array': return nativeItems('array', branch, false);
    case 'procref': return nativeItems('procref', branch, false);
  }
  return [];
}

// ------------------------------------------------------------ signature help
connection.onSignatureHelp(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return null;
  const text = doc.getText(); const off = doc.offsetAt(p.position);
  // find the open '(' of the call we are in
  let depth = 0; let i = off - 1; let commas = 0;
  for (; i >= 0 && off - i < 2000; i--) {
    const c = text[i];
    if (c === ')') depth++;
    else if (c === '(') { if (depth === 0) break; depth--; }
    else if (c === ',' && depth === 0) commas++;
    else if (c === ';' || c === '\n' && depth === 0 && /\b(then|do)\s*$/.test(text.slice(text.lastIndexOf('\n', i - 1) + 1, i))) return null;
  }
  if (i < 0 || text[i] !== '(') return null;
  const res = checked(doc.uri); if (!res) return null;
  const nameEnd = i; let ns = i; while (ns > 0 && /[A-Za-z0-9_]/.test(text[ns - 1])) ns--;
  const r = res.refs.find(x => x.start === ns && x.end === nameEnd) ?? res.refs.find(x => x.end === nameEnd);
  if (!r) return null;
  const sigs: SignatureInformation[] = [];
  if (r.def.kind === 'procs') for (const pd of r.def.procs) sigs.push({ label: procSig(pd), parameters: pd.params.map(x => ({ label: (x.isRef ? 'ref ' : '') + typeText(x.type) + ' ' + x.name })) });
  else if (r.def.kind === 'native' && r.def.member && aiMember(r.def.cls, r.def.member)) {
    const a = aiMember(r.def.cls, r.def.member)!;
    for (const s of a.m.sigs) sigs.push({ label: aiSigText(a.cls, r.def.member, s), documentation: a.m.doc, parameters: s.params.map(([n, t]) => ({ label: `${t} ${n}` })) });
  }
  else if (r.def.kind === 'native' && r.def.member && r.def.info) {
    const m = r.def.info;
    for (const a of (m.arities.length ? m.arities : [0])) { const ps = m.params?.[a] ?? Array(a).fill('?'); sigs.push({ label: nativeSig(r.def.cls, r.def.member, { ...m, arities: [a] })[0], parameters: ps.map((x, k) => ({ label: `${x === '?' ? '…' : x} #${k + 1}` })) }); }
  } else return null;
  if (!sigs.length) return null;
  let active = sigs.findIndex(s => (s.parameters?.length ?? 0) > commas);
  if (active < 0) active = 0;
  const help: SignatureHelp = { signatures: sigs, activeSignature: active, activeParameter: commas };
  return help;
});

// ------------------------------------------------------------ symbols
connection.onDocumentSymbol(p => {
  const doc = documents.get(p.textDocument.uri); if (!doc) return [];
  const f = prog.files.get(doc.uri); if (!f) return [];
  const rng = (s: number, e: number) => ({ start: doc.positionAt(s), end: doc.positionAt(e) });
  const cls = (cd: ClassDecl): DocumentSymbol => ({
    name: cd.name, kind: SymbolKind.Class, range: rng(cd.start, cd.end), selectionRange: rng(cd.nameRange.start, cd.nameRange.end), detail: cd.base ? 'inherit ' + cd.base.name : undefined,
    children: cd.members.map(m => m.kind === 'class' ? cls(m)
      : m.kind === 'proc' ? { name: m.procKind === 'proc' ? m.name : m.procKind, kind: m.procKind === 'proc' ? SymbolKind.Method : SymbolKind.Constructor, range: rng(m.start, m.end), selectionRange: rng(m.nameRange.start, m.nameRange.end), detail: '(' + m.params.map(x => typeText(x.type)).join(', ') + ')' }
      : { name: m.name, kind: m.isConst ? SymbolKind.Constant : SymbolKind.Field, range: rng(m.start, m.end), selectionRange: rng(m.nameRange.start, m.nameRange.end), detail: typeText(m.type) }),
  });
  return f.ast.classes.map(cls);
});

connection.onWorkspaceSymbol(p => {
  const q = p.query.toLowerCase(); const out: any[] = [];
  for (const [uri, f] of prog.files) {
    const u = uri.replace(/^lib:/, '');
    const visit = (cd: ClassDecl, outer?: string) => {
      const qn = outer ? outer + '.' + cd.name : cd.name;
      if (!q || qn.toLowerCase().includes(q)) out.push({ name: qn, kind: SymbolKind.Class, location: locOf(u, f.text, cd.nameRange.start, cd.nameRange.end) });
      for (const m of cd.members) {
        if (m.kind === 'class') visit(m, qn);
        else if (m.kind === 'proc' && m.procKind === 'proc' && q && m.name.toLowerCase().includes(q)) out.push({ name: m.name, kind: SymbolKind.Method, containerName: qn, location: locOf(u, f.text, m.nameRange.start, m.nameRange.end) });
      }
    };
    f.ast.classes.forEach(c => visit(c));
    if (out.length > 500) break;
  }
  return out;
});

documents.listen(connection);
// ------------------------------------------------------------ fixes: unused variables, formatting
function toTextEdits(text: string, edits: Edit[]): TextEdit[] {
  const td = TextDocument.create('x', 'usl', 0, text);
  return edits.map(e => TextEdit.replace({ start: td.positionAt(e.start), end: td.positionAt(e.end) }, e.text));
}
// removes unused locals in one file, several passes (removing one can make another unused); edits on the original text
function unusedEditsFor(uri: string, only?: number): { edits: Edit[]; removed: string[]; kept: { name: string; reason: string }[] } {
  const f0 = prog.files.get(uri);
  if (!f0) return { edits: [], removed: [], kept: [] };
  const orig = f0.text; const p = f0.path;
  let composed: Edit[] = []; const removed: string[] = []; let kept: { name: string; reason: string }[] = [];
  try {
    for (let pass = 0; pass < (only !== undefined ? 1 : 6); pass++) {
      const text = applyEdits(orig, composed);
      if (pass) prog.setFile(uri, p, text, settings.scriptBranch);
      const res = prog.check(uri, settings);
      const u = unusedVariableEdits(text, res.file!.ast.classes, res, only, settings.unusedCalls);
      if (pass === 0 || u.kept.length < kept.length) kept = u.kept;
      if (!u.edits.length) break;
      const back = pass ? mapBack(composed, u.edits) : u.edits;
      if (!back.length) break;
      composed = [...composed, ...back].sort((a, b) => a.start - b.start);
      removed.push(...u.removed);
    }
  } finally { prog.setFile(uri, p, orig, settings.scriptBranch); }
  return { edits: composed, removed, kept };
}

connection.onCodeAction(p => {
  const out: CodeAction[] = [];
  const doc = documents.get(p.textDocument.uri);
  if (!doc || !prog.files.get(p.textDocument.uri)) return out;
  for (const d of p.context.diagnostics) {
    if (d.source !== 'usl' || d.code !== 'unused' || !/^Variable '/.test(d.message)) continue;
    const u = unusedEditsFor(doc.uri, doc.offsetAt(d.range.start));
    if (!u.edits.length) continue;
    const title = /only compared with null/.test(d.message) ? `Use the value of '${u.removed[0]}' directly in the null check` : `Remove unused variable '${u.removed[0]}'`;
    out.push({ title, kind: CodeActionKind.QuickFix, diagnostics: [d], isPreferred: true, edit: { changes: { [doc.uri]: toTextEdits(doc.getText(), u.edits) } } });
  }
  const wantAll = !p.context.only || p.context.only.some(k => k.startsWith(CodeActionKind.Source) || k.startsWith(CodeActionKind.QuickFix));
  if (wantAll && (out.length || p.context.only?.some(k => k.startsWith(CodeActionKind.Source)))) {
    const u = unusedEditsFor(doc.uri);
    const kind = p.context.only?.some(k => k.startsWith(CodeActionKind.Source)) && !out.length ? CodeActionKind.Source + '.removeUnused.usl' : CodeActionKind.QuickFix;
    if (u.edits.length) out.push({ title: `Remove all unused variables in this file (${u.removed.length})`, kind, edit: { changes: { [doc.uri]: toTextEdits(doc.getText(), u.edits) } } });
  }
  return out;
});

// Format = simplify (changes code: return parens, true / false and "" comparisons) + layout (spaces only)
function formatText(uri: string, text: string, indent: string, tabSize: number): { edits: Edit[]; skipped?: string } {
  let text1 = text;
  if (settings.returnParens || settings.boolCompares || settings.emptyStrings || settings.defaultInits || settings.constructorDefaults || settings.emptyStringsInComments || settings.emptyConstructors) {
    const f = prog.files.get(uri);
    if (f) {
      const p = f.path; const orig = f.text;
      try {
        if (orig !== text) prog.setFile(uri, p, text, settings.scriptBranch);
        const res = prog.check(uri, settings);
        const simp = simplifyEdits(text, res.file!.ast.classes, res, { returnParens: settings.returnParens, boolCompares: settings.boolCompares, emptyStrings: settings.emptyStrings, defaultInits: settings.defaultInits, constructorDefaults: settings.constructorDefaults, emptyStringsInComments: settings.emptyStrings && settings.emptyStringsInComments, stringFunctions: settings.emptyStrings && settings.emptyStringsInComments ? prog.stringFunctionNames() : undefined, emptyConstructors: settings.emptyConstructors, baseInfo: settings.emptyConstructors ? prog.baseProcInfo(res.file!) : undefined, commentCode: settings.commentCode });
        if (simp.length) {
          const t1 = applyEdits(text, simp);
          if (parse(t1).errors.length <= res.file!.ast.errors.length) text1 = t1;   // never make a file worse
          else connection.console.warn(`USL format: the simplification of ${relPath(p)} was skipped (it would not parse)`);
        }
      } catch (e) { connection.console.error(`USL format: simplify failed: ${e}`); }
      finally { if (orig !== text) prog.setFile(uri, p, orig, settings.scriptBranch); }
    }
  }
  const r = formatEdits(text1, { indent, innerSpaces: settings.innerSpaces, tabSize, alignMembers: settings.alignMembers, operatorSpaces: settings.operatorSpaces, keywordSpaces: settings.keywordSpaces, commaSpaces: settings.commaSpaces, statementSpaces: settings.statementSpaces, commentCode: settings.commentCode });
  if (r.skipped) return { edits: [], skipped: r.skipped };
  if (text1 === text) return { edits: r.edits };
  return { edits: diffEdit(text, applyEdits(text1, r.edits)) };
}

connection.onDocumentFormatting(p => {
  const doc = documents.get(p.textDocument.uri);
  if (!doc) return [];
  const indent = p.options.insertSpaces ? ' '.repeat(p.options.tabSize || 4) : '\t';
  const r = formatText(doc.uri, doc.getText(), indent, p.options.tabSize || 4);
  if (r.skipped) { connection.window.showWarningMessage(`USL format: ${r.skipped}`); return []; }
  return toTextEdits(doc.getText(), r.edits);
});

// the files the workspace commands change: the active mods' folders when the load order is known, else all workspace files
function workspaceTargets(): { uris: string[]; where: string } {
  const own = loadOrder?.ownDirs.map(d => d.replace(/\\/g, '/').toLowerCase().replace(/\/?$/, '/')) ?? [];
  const uris: string[] = [];
  for (const [uri, f] of prog.files) {
    if (f.lib) continue;
    if (own.length && !own.some(d => f.path.replace(/\\/g, '/').toLowerCase().startsWith(d))) continue;
    uris.push(uri);
  }
  return { uris, where: own.length ? loadOrder!.ownDirs.join(', ') : workspaceFolders.join(', ') };
}
function writeKeepingEncoding(file: string, text: string) {
  const buf = fs.readFileSync(file);
  const bom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const utf8 = !buf.toString('utf8').includes('\ufffd');
  const out = utf8 ? Buffer.concat([bom ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0), Buffer.from(text, 'utf8')]) : Buffer.from(text, 'latin1');
  fs.writeFileSync(file, out);
}
async function applyToFiles(changes: Map<string, Edit[]>): Promise<number> {
  const open: Record<string, TextEdit[]> = {};
  let n = 0;
  for (const [uri, edits] of changes) {
    if (!edits.length) continue;
    const doc = documents.get(uri);
    if (doc) { open[uri] = toTextEdits(doc.getText(), edits); n++; continue; }
    const f = prog.files.get(uri)!;
    try { const t = applyEdits(f.text, edits); writeKeepingEncoding(f.path, t); prog.setFile(uri, f.path, t, settings.scriptBranch); n++; } catch (e) { connection.console.error(`USL: writing ${f.path} failed: ${e}`); }
  }
  if (Object.keys(open).length) await connection.workspace.applyEdit({ changes: open });
  cache.clear();
  for (const d of documents.all()) schedule(d.uri, 300);
  return n;
}

connection.onRequest('usl/targets', () => { const t = workspaceTargets(); return { files: t.uris.length, where: t.where }; });
connection.onRequest('usl/removeUnusedAll', async () => {
  const { uris } = workspaceTargets();
  const changes = new Map<string, Edit[]>(); let removed = 0; const kept: string[] = [];
  for (const uri of uris) {
    const u = unusedEditsFor(uri);
    if (u.edits.length) { changes.set(uri, u.edits); removed += u.removed.length; }
    for (const k of u.kept) kept.push(`${relPath(prog.files.get(uri)!.path)}: '${k.name}' kept: ${k.reason}`);
  }
  const files = await applyToFiles(changes);
  for (const k of kept) connection.console.log('USL: ' + k);
  return { files, removed, kept: kept.length };
});
connection.onRequest('usl/formatAll', async (p: { indent?: string; tabSize?: number }) => {
  const { uris } = workspaceTargets();
  const changes = new Map<string, Edit[]>(); const skipped: string[] = [];
  for (const uri of uris) {
    const f = prog.files.get(uri)!;
    const text = documents.get(uri)?.getText() ?? f.text;
    const r = formatText(uri, text, p?.indent ?? '\t', p?.tabSize ?? 4);
    if (r.skipped) skipped.push(`${relPath(f.path)}: ${r.skipped}`);
    else if (r.edits.length) changes.set(uri, r.edits);
  }
  const files = await applyToFiles(changes);
  for (const s of skipped) connection.console.warn('USL format skipped ' + s);
  return { files, skipped: skipped.length, skippedList: skipped.slice(0, 20) };
});

connection.listen();

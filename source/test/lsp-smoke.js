const cp = require('child_process'), path = require('path'), fs = require('fs');
const rpc = require('vscode-jsonrpc/node');
const root = process.argv[2]; const file = process.argv[3];
const proc = cp.spawn('node', [path.join(__dirname, '../dist/server.js'), '--stdio']);
const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(proc.stdout), new rpc.StreamMessageWriter(proc.stdin));
const diags = {};
conn.onNotification('textDocument/publishDiagnostics', p => { diags[p.uri] = p.diagnostics; });
conn.onNotification('window/logMessage', p => console.log('LOG', p.message));
conn.onRequest('workspace/configuration', p => p.items.map(() => ({ gameScriptFolders: process.env.USL_LIB ? [process.env.USL_LIB] : [] })));
conn.listen();
const uri = 'file://' + file; let ver = 1;
const orig = fs.readFileSync(file, 'latin1');
const posOf = (text, off) => { const b = text.slice(0, off).split('\n'); return { line: b.length - 1, character: b[b.length - 1].length }; };
(async () => {
  await conn.sendRequest('initialize', { processId: null, rootUri: 'file://' + root, workspaceFolders: [{ uri: 'file://' + root, name: 'w' }], capabilities: { workspace: { configuration: true } } });
  conn.sendNotification('initialized', {});
  conn.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'usl', version: ver, text: orig } });
  await new Promise(r => setTimeout(r, 3000));
  const ep = orig.indexOf('endproc');
  for (const probe of ['CSrvWrap.', 'GetPos().', 'var CObjList xL; xL.', 'Random.', 'var ^CFlock pxF; pxF^.', 'm_']) {
    const text = orig.slice(0, ep) + '\t' + probe + '\n\t' + orig.slice(ep);
    conn.sendNotification('textDocument/didChange', { textDocument: { uri, version: ++ver }, contentChanges: [{ text }] });
    const c = await conn.sendRequest('textDocument/completion', { textDocument: { uri }, position: posOf(text, ep + 1 + probe.length) });
    const items = Array.isArray(c) ? c : c.items; console.log(`completion '${probe}':`, items.length, items.slice(0, 10).map(i => i.label).join(', '));
  }
  conn.sendNotification('textDocument/didChange', { textDocument: { uri, version: ++ver }, contentChanges: [{ text: orig }] });
  // hover / definition / signature on a script call
  const m = /\b(Update\w*|Add\w*)\(/.exec(orig);
  if (m) {
    const pos = posOf(orig, m.index + 2);
    console.log('hover', m[1], JSON.stringify(await conn.sendRequest('textDocument/hover', { textDocument: { uri }, position: pos })).slice(0, 300));
    console.log('definition', JSON.stringify(await conn.sendRequest('textDocument/definition', { textDocument: { uri }, position: pos })).slice(0, 220));
    console.log('signature', JSON.stringify(await conn.sendRequest('textDocument/signatureHelp', { textDocument: { uri }, position: posOf(orig, m.index + m[0].length) })).slice(0, 300));
  }
  const g = orig.indexOf('GetPos'); console.log('hover native', JSON.stringify(await conn.sendRequest('textDocument/hover', { textDocument: { uri }, position: posOf(orig, g + 2) })).slice(0, 300));
  console.log('symbols', JSON.stringify(await conn.sendRequest('textDocument/documentSymbol', { textDocument: { uri } })).slice(0, 200));
  await new Promise(r => setTimeout(r, 800));
  const d = diags[uri] || []; console.log('diagnostics', d.length, d.slice(0, 6).map(x => (x.range.start.line + 1) + ' [' + x.severity + '] ' + x.message));
  const refs = await conn.sendRequest('textDocument/references', { textDocument: { uri }, position: posOf(orig, orig.indexOf('class ') + 7), context: { includeDeclaration: true } });
  console.log('references to class', refs.length);
  proc.kill(); process.exit(0);
})();

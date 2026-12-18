// node test/lsp-v8.js <Data folder>: hover / completion of engine constants and Format Document twice (needs dist/server.js)
const cp = require('child_process'), fs = require('fs'), path = require('path');
const rpc = require(path.join(__dirname, '../node_modules/vscode-jsonrpc/node'));
const root = process.argv[2];
const proc = cp.spawn('node', [path.join(__dirname, '../dist/server.js'), '--stdio']);
const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(proc.stdout), new rpc.StreamMessageWriter(proc.stdin));
conn.onRequest('workspace/configuration', p => p.items.map(() => ({})));
conn.onNotification('window/logMessage', () => {});
conn.listen();
const posOf = (text, off) => { const b = text.slice(0, off).split('\n'); return { line: b.length - 1, character: b[b.length - 1].length }; };
(async () => {
  await conn.sendRequest('initialize', { processId: null, rootUri: 'file://' + root, workspaceFolders: [{ uri: 'file://' + root, name: 'w' }], capabilities: { workspace: { configuration: true } } });
  conn.sendNotification('initialized', {});
  await new Promise(r => setTimeout(r, 4000));
  const f = root + '/MIRAGE/Scripts/Game/UI/Info.usl', uri = 'file://' + f;
  let text = fs.readFileSync(f, 'latin1') + '\nclass CLspTest\n\tproc void T()\n\t\tvar int i = CMiniMap.LT_Units;\n\t\tvar int j = CMiniMap.\n\tendproc;\nendclass;\n';
  conn.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'usl', version: 1, text } });
  await new Promise(r => setTimeout(r, 2500));
  for (const needle of ['CT_ObjAttribs', 'LT_Units']) {
    const off = text.indexOf(needle);
    const h = await conn.sendRequest('textDocument/hover', { textDocument: { uri }, position: posOf(text, off + 2) });
    console.log('=== hover ' + needle + '\n' + (h ? h.contents.value : 'null'));
  }
  const c = await conn.sendRequest('textDocument/completion', { textDocument: { uri }, position: posOf(text, text.indexOf('CMiniMap.\n') + 9) });
  const items = c.items || c; console.log('=== completion CMiniMap.', items.length, items.filter(i => /^LT_|^MB_/.test(i.label)).map(i => i.label + ' | ' + i.detail).slice(0, 6));
  proc.kill(); process.exit(0);
})();

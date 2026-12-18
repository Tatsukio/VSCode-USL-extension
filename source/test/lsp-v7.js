// node test/lsp-v7.js <Data folder> <file relative to it> [out]: Format Document through the language server, twice (the second must return no edits)
const cp = require('child_process'), fs = require('fs');
const rpc = require('/home/claude/work/usl-vscode/node_modules/vscode-jsonrpc/node');
const root = process.argv[2], rel = process.argv[3];
const proc = cp.spawn('node', ['/home/claude/work/usl-vscode/dist/server.js', '--stdio']);
const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(proc.stdout), new rpc.StreamMessageWriter(proc.stdin));
conn.onRequest('workspace/configuration', p => p.items.map(() => ({})));
conn.onNotification('window/logMessage', () => {});
conn.listen();
const apply = (text, edits) => { const ls = text.split('\n'); const off = p => ls.slice(0, p.line).reduce((a, l) => a + l.length + 1, 0) + p.character;
  const es = edits.map(e => ({ s: off(e.range.start), e: off(e.range.end), t: e.newText })).sort((a, b) => b.s - a.s); for (const e of es) text = text.slice(0, e.s) + e.t + text.slice(e.e); return text; };
(async () => {
  await conn.sendRequest('initialize', { processId: null, rootUri: 'file://' + root, workspaceFolders: [{ uri: 'file://' + root, name: 'w' }], capabilities: { workspace: { configuration: true } } });
  conn.sendNotification('initialized', {});
  await new Promise(r => setTimeout(r, 4000));
  const f = root + '/' + rel, uri = 'file://' + f, text = fs.readFileSync(f, 'latin1');
  conn.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'usl', version: 1, text } });
  await new Promise(r => setTimeout(r, 2500));
  const e1 = await conn.sendRequest('textDocument/formatting', { textDocument: { uri }, options: { tabSize: 4, insertSpaces: false } });
  const t2 = apply(text, e1); if (process.argv[4]) fs.writeFileSync(process.argv[4], t2, 'latin1');
  conn.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: t2 }] });
  await new Promise(r => setTimeout(r, 2500));
  const e2 = await conn.sendRequest('textDocument/formatting', { textDocument: { uri }, options: { tabSize: 4, insertSpaces: false } });
  console.log('first', e1.length, 'second', e2.length);
  proc.kill(); process.exit(0);
})();

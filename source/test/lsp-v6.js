// node test/lsp-v6.js <DataDir> <file>: Format Document through the server; prints the result (nothing is written)
const cp = require('child_process'), path = require('path'), fs = require('fs');
const rpc = require('vscode-jsonrpc/node');
const [root, file] = process.argv.slice(2);
const proc = cp.spawn('node', [path.join(__dirname, '../dist/server.js'), '--stdio']);
const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(proc.stdout), new rpc.StreamMessageWriter(proc.stdin));
conn.onNotification('window/logMessage', p => { if (/format/i.test(p.message)) console.log('LOG', p.message.slice(0, 300)); });
conn.onNotification('window/showMessage', p => console.log('MSG', p.message));
conn.onRequest('workspace/configuration', p => p.items.map(() => ({})));
conn.listen();
const offOf = (text, pos) => { const ls = text.split('\n'); let o = 0; for (let i = 0; i < pos.line; i++) o += ls[i].length + 1; return o + pos.character; };
(async () => {
  await conn.sendRequest('initialize', { processId: null, rootUri: 'file://' + root, workspaceFolders: [{ uri: 'file://' + root, name: 'w' }], capabilities: { workspace: { configuration: true } } });
  conn.sendNotification('initialized', {});
  await new Promise(r => setTimeout(r, 4000));
  const uri = 'file://' + file; const text = fs.readFileSync(file, 'latin1');
  conn.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'usl', version: 1, text } });
  await new Promise(r => setTimeout(r, 2500));
  const fe = await conn.sendRequest('textDocument/formatting', { textDocument: { uri }, options: { tabSize: 4, insertSpaces: false } });
  let out = text; for (const e of [...fe].sort((a, b) => offOf(text, b.range.start) - offOf(text, a.range.start))) out = out.slice(0, offOf(text, e.range.start)) + e.newText + out.slice(offOf(text, e.range.end));
  fs.writeFileSync('/tmp/claude-0/-home-claude/caf3aded-134f-57f9-b273-236a9a819611/scratchpad/lsp6_out.usl', out, 'latin1');
  console.log('edits', fe.length, 'changed', out !== text);
  conn.sendNotification('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: out }] });
  await new Promise(r => setTimeout(r, 1500));
  const fe2 = await conn.sendRequest('textDocument/formatting', { textDocument: { uri }, options: { tabSize: 4, insertSpaces: false } });
  console.log('second format edits', fe2.length);
  proc.kill(); process.exit(0);
})();

// node test/lsp-v4.js <DataDir>: load order, quick fix, formatting, workspace commands (changes files in DataDir!)
const cp = require('child_process'), path = require('path'), fs = require('fs');
const rpc = require('vscode-jsonrpc/node');
const root = process.argv[2];
const proc = cp.spawn('node', [path.join(__dirname, '../dist/server.js'), '--stdio']);
const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(proc.stdout), new rpc.StreamMessageWriter(proc.stdin));
const diags = {};
conn.onNotification('textDocument/publishDiagnostics', p => { diags[p.uri] = p.diagnostics; });
conn.onNotification('window/logMessage', p => console.log('LOG', p.message.slice(0, 400)));
conn.onNotification('window/showMessage', p => console.log('MSG', p.message));
conn.onRequest('workspace/configuration', p => p.items.map(() => ({ mods: process.env.MODS ? process.env.MODS.split(',') : [] })));
conn.onRequest('workspace/applyEdit', p => { console.log('applyEdit for', Object.keys(p.edit.changes).length, 'open files'); return { applied: true }; });
conn.listen();
const posOf = (text, off) => { const b = text.slice(0, off).split('\n'); return { line: b.length - 1, character: b[b.length - 1].length }; };
const open = (f) => { const uri = 'file://' + f; const text = fs.readFileSync(f, 'latin1'); conn.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'usl', version: 1, text } }); return { uri, text }; };
(async () => {
  await conn.sendRequest('initialize', { processId: null, rootUri: 'file://' + root, workspaceFolders: [{ uri: 'file://' + root, name: 'w' }], capabilities: { workspace: { configuration: true, applyEdit: true } } });
  conn.sendNotification('initialized', {});
  await new Promise(r => setTimeout(r, 4000));
  console.log('mods', JSON.stringify(await conn.sendRequest('usl/mods')).slice(0, 600));
  const a = open(root + '/MIRAGE/Scripts/Game/controller/MultiCameraController.usl');
  const b = open(root + '/MIRAGE/Scripts/Game/controller/GameCameraModuleLE.usl');
  const c = open(root + '/Base/Scripts/Ai/goals/AiGoalBuildVillage.usl');
  await new Promise(r => setTimeout(r, 2500));
  for (const x of [a, b, c]) console.log(path.basename(x.uri), (diags[x.uri] || []).filter(d => d.severity <= 2 || /compile/.test(d.message)).map(d => (d.range.start.line + 1) + ' [' + d.severity + '] ' + d.message).slice(0, 5));
  // quick fix on a file with an unused variable
  const cb = open(root + '/MIRAGE/Scripts/Game/UI/CommandBarEx/CommandBar.usl');
  await new Promise(r => setTimeout(r, 2500));
  const un = (diags[cb.uri] || []).filter(d => d.code === 'unused' && /^Variable/.test(d.message));
  console.log('unused in CommandBar', un.length, JSON.stringify(un.slice(0, 3).map(d => (d.range.start.line+1) + ' ' + d.message)));
  if (un[0]) {
    const acts = await conn.sendRequest('textDocument/codeAction', { textDocument: { uri: cb.uri }, range: un[0].range, context: { diagnostics: [un[0]] } });
    for (const x of acts) console.log('action', x.title, JSON.stringify(x.edit.changes[cb.uri].slice(0, 3)));
  }
  const fe = await conn.sendRequest('textDocument/formatting', { textDocument: { uri: cb.uri }, options: { tabSize: 4, insertSpaces: false } });
  console.log('formatting edits', fe.length);
  console.log('targets', JSON.stringify(await conn.sendRequest('usl/targets')));
  if (process.env.ALL) {
    console.log('removeUnusedAll', JSON.stringify(await conn.sendRequest('usl/removeUnusedAll')));
    console.log('formatAll', JSON.stringify(await conn.sendRequest('usl/formatAll', { indent: '\t' })));
    console.log('checkAll', JSON.stringify(await conn.sendRequest('usl/checkAll')));
  }
  proc.kill(); process.exit(0);
})();

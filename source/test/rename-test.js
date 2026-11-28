const cp = require('child_process'), path = require('path'), fs = require('fs');
const rpc = require('vscode-jsonrpc/node');
const root = process.argv[2];
const proc = cp.spawn('node', [path.join(__dirname, '../dist/server.js'), '--stdio']);
const conn = rpc.createMessageConnection(new rpc.StreamMessageReader(proc.stdout), new rpc.StreamMessageWriter(proc.stdin));
conn.onRequest('workspace/configuration', p => p.items.map(() => ({ gameScriptFolders: [] })));
conn.onNotification('textDocument/publishDiagnostics', () => {});
conn.listen();
const posOf = (text, off) => { const b = text.slice(0, off).split('\n'); return { line: b.length - 1, character: b[b.length - 1].length }; };
const A = root + '/Scripts/Server/A.usl', B = root + '/Scripts/Server/B.usl';
const ta = fs.readFileSync(A, 'latin1'), tb = fs.readFileSync(B, 'latin1');
(async () => {
  await conn.sendRequest('initialize', { processId: null, rootUri: 'file://' + root, workspaceFolders: [{ uri: 'file://' + root, name: 'w' }], capabilities: { workspace: { configuration: true } } });
  conn.sendNotification('initialized', {});
  conn.sendNotification('textDocument/didOpen', { textDocument: { uri: 'file://' + A, languageId: 'usl', version: 1, text: ta } });
  await new Promise(r => setTimeout(r, 1500));
  const tryIt = async (label, file, text, needle, k, newName) => {
    const pos = posOf(text, text.indexOf(needle) + k);
    try {
      const pr = await conn.sendRequest('textDocument/prepareRename', { textDocument: { uri: 'file://' + file }, position: pos });
      const ed = await conn.sendRequest('textDocument/rename', { textDocument: { uri: 'file://' + file }, position: pos, newName });
      const sum = Object.entries(ed.changes).map(([u, es]) => path.basename(u) + ':' + es.map(e => (e.range.start.line + 1) + '.' + e.range.start.character).join(',')).join(' ');
      console.log(label, 'OK placeholder=' + pr.placeholder, sum);
    } catch (e) { console.log(label, 'REFUSED:', e.message); }
  };
  await tryIt('field', A, ta, 'm_iCount;', 2, 'm_iTotal');
  await tryIt('proc (virtual, in derived)', A, ta, 'Helper()', 2, 'DoHelp');
  await tryIt('exported proc', A, ta, 'Bump(int', 1, 'Increase');
  await tryIt('local', A, ta, 'iNew =', 1, 'iSum');
  await tryIt('param', A, ta, 'p_iBy)', 2, 'p_iAmount');
  await tryIt('class', A, ta, 'CBaseThing', 2, 'CThing');
  await tryIt('engine override', A, ta, 'OnTick', 2, 'OnTick2');
  await tryIt('engine name', A, ta, 'CGameObj', 2, 'X');
  await tryIt('clash member', A, ta, 'iNew =', 1, 'm_iCount');
  await tryIt('keyword', A, ta, 'iNew =', 1, 'endif');
  proc.kill(); process.exit(0);
})();

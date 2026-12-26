// node test/lsp-v9.js <Data folder>: hover on declarations shows the default value; Format Document on a test class (needs dist/server.js)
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
  const f = root + '/MIRAGE/Scripts/Game/LspTest9.usl', uri = 'file://' + f;
  const text = 'class CLspTest9 inherit CWindow\n\tvar ^CWindow m_pxW;\n\tvar CFourCC m_xType;\n\texport constructor()\n\tendconstructor;\n\tproc void T()\n\t\tvar string sA;\n\t\tvar int iB = 0;\n\t\tvar array int aiC;\n\t\tvar vec3 vD = {1.0,0.0,0.0};\n\t\tvar ^CWindow pxE = null;\n\t\tvar CGuid xG;xG.Generate();\n\t\t//if(sA==true)then\n\tendproc;\nendclass;\n';
  conn.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'usl', version: 1, text } });
  await new Promise(r => setTimeout(r, 2500));
  for (const needle of ['m_pxW', 'm_xType', 'sA;', 'iB', 'aiC', 'vD', 'pxE', 'xG;']) {
    const off = text.indexOf(needle);
    const h = await conn.sendRequest('textDocument/hover', { textDocument: { uri }, position: posOf(text, off + 1) });
    console.log('=== hover ' + needle + '\n' + (h ? h.contents.value : 'null'));
  }
  const e = await conn.sendRequest('textDocument/formatting', { textDocument: { uri }, options: { tabSize: 4, insertSpaces: false } });
  let t = text; for (const x of e.slice().reverse()) { const s = off2(t, x.range.start), en = off2(t, x.range.end); t = t.slice(0, s) + x.newText + t.slice(en); }
  console.log('=== formatted\n' + t);
  proc.kill(); process.exit(0);
})();
function off2(text, p) { const ls = text.split('\n'); let o = 0; for (let i = 0; i < p.line; i++) o += ls[i].length + 1; return o + p.character; }

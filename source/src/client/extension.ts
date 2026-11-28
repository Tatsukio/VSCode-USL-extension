import * as path from 'path';
import * as vscode from 'vscode';
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext) {
  const serverModule = context.asAbsolutePath(path.join('dist', 'server.js'));
  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: { module: serverModule, transport: TransportKind.ipc, options: { execArgv: ['--nolazy', '--inspect=6011'] } },
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: 'file', language: 'usl' }, { scheme: 'untitled', language: 'usl' }],
    synchronize: { configurationSection: 'usl', fileEvents: [vscode.workspace.createFileSystemWatcher('**/*.usl'), vscode.workspace.createFileSystemWatcher('**/*.{info,ini,INFO,INI,Info,Ini}')] },
  };
  client = new LanguageClient('usl', 'USL Language Server', serverOptions, clientOptions);
  await client.start();

  context.subscriptions.push(
    vscode.commands.registerCommand('usl.checkAll', async () => {
      const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'USL: checking all scripts…' },
        () => client!.sendRequest<{ files: number; error: number; warning: number }>('usl/checkAll'));
      vscode.window.showInformationMessage(`USL: ${r.files} files checked: ${r.error} errors, ${r.warning} warnings (see Problems).`);
    }),
    vscode.commands.registerCommand('usl.clearAll', () => client!.sendRequest('usl/clearAll')),
    vscode.commands.registerCommand('usl.selectMods', selectMods),
    vscode.commands.registerCommand('usl.showLoadOrder', showLoadOrder),
    vscode.commands.registerCommand('usl.removeUnusedAll', async () => {
      const t = await client!.sendRequest<{ files: number; where: string }>('usl/targets');
      const ok = await vscode.window.showWarningMessage(`Remove unused local variables in ${t.files} .usl files?`,
        { modal: true, detail: `Folders: ${t.where}\n\nOpen files get the changes as unsaved edits (Ctrl+Z works). Files that are not open are changed on disk directly; use git to see or undo the changes.` }, 'Remove');
      if (ok !== 'Remove') return;
      const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'USL: removing unused variables…' },
        () => client!.sendRequest<{ files: number; removed: number; kept: number }>('usl/removeUnusedAll'));
      vscode.window.showInformationMessage(`USL: ${r.removed} unused variables removed in ${r.files} files.` + (r.kept ? ` ${r.kept} were kept (reasons: Output > USL Language Server).` : ''));
    }),
    vscode.commands.registerCommand('usl.formatAll', async () => {
      const t = await client!.sendRequest<{ files: number; where: string }>('usl/targets');
      const ed = vscode.workspace.getConfiguration('editor', { languageId: 'usl' });
      const indent = ed.get<boolean>('insertSpaces') ? ' '.repeat(ed.get<number>('tabSize') ?? 4) : '\t';
      const ok = await vscode.window.showWarningMessage(`Format (indentation and spaces) ${t.files} .usl files?`,
        { modal: true, detail: `Folders: ${t.where}\nIndentation: ${indent === '\t' ? 'tabs' : indent.length + ' spaces'}\n\nOpen files get the changes as unsaved edits. Files that are not open are changed on disk directly; use git to see or undo the changes.` }, 'Format');
      if (ok !== 'Format') return;
      const r = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'USL: formatting…' },
        () => client!.sendRequest<{ files: number; skipped: number; skippedList: string[] }>('usl/formatAll', { indent, tabSize: ed.get<number>('tabSize') ?? 4 }));
      vscode.window.showInformationMessage(`USL: ${r.files} files formatted.` + (r.skipped ? ` ${r.skipped} skipped (see Output > USL Language Server), e.g. ${r.skippedList[0]}` : ''));
    }),
  );
}

interface ModsInfo { dataDir: string; available: { id: string; info: string; version: string; type: string; priority: number; requires: string[]; excludes: string[] }[]; active: string[]; units?: { name: string; ini: string; files: number; missing: string[] }[]; notes?: string[]; }

async function selectMods() {
  const m = await client!.sendRequest<ModsInfo>('usl/mods');
  if (!m.dataDir) { vscode.window.showWarningMessage('USL: no Data/Info folder with .info files found in the workspace (or above it), or usl.modLoadOrder is off.'); return; }
  const cfg = vscode.workspace.getConfiguration('usl');
  const chosen = new Set((cfg.get<string[]>('mods') ?? []).map(x => x.toLowerCase()));
  const items = m.available.map(a => ({
    label: a.id, description: `${a.info} ${a.version}`.trim(),
    detail: `type ${a.type}, priority ${a.priority}` + (a.requires.length ? `, requires ${a.requires.join(', ')}` : '') + (a.excludes.length ? `, excludes ${a.excludes.join(', ')}` : '') + (m.active.includes(a.id) && !chosen.has(a.id.toLowerCase()) ? ' (active now)' : ''),
    picked: chosen.size ? chosen.has(a.id.toLowerCase()) : m.active.includes(a.id),
  }));
  const pick = await vscode.window.showQuickPick(items, { canPickMany: true, title: 'USL: mods to load (from Data/Info/*.info)', placeHolder: 'The required mods are added automatically. None = Base only.' });
  if (!pick) return;
  const target = vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await cfg.update('mods', pick.map(p => p.label), target);
  await showLoadOrder();
}

async function showLoadOrder() {
  const m = await client!.sendRequest<ModsInfo>('usl/mods');
  if (!m.dataDir) { vscode.window.showInformationMessage('USL: no mod load order (no Data/Info folder found, or usl.modLoadOrder is off).'); return; }
  const units = (m.units ?? []).map(u => `${u.name}: ${u.files} files` + (u.missing.length ? ` (${u.missing.length} not found)` : '')).join(', ');
  vscode.window.showInformationMessage(`USL load order: ${[...m.active, 'Base'].join(' > ')}. ${units}.` + (m.notes?.length ? ' ' + m.notes.join(' ') : ''));
}

export function deactivate() { return client?.stop(); }

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { DEFAULT_GATEWAY_PORT, parseSshHosts, upsertRemoteForward } from '@agy-byom-ide/core';

export function getSshConfigPath(): string {
  return path.join(os.homedir(), '.ssh', 'config');
}

export async function configureSshHostTunnelInteractive(port = DEFAULT_GATEWAY_PORT): Promise<void> {
  const sshPath = getSshConfigPath();
  const existing = fs.existsSync(sshPath) ? fs.readFileSync(sshPath, 'utf8') : '';
  const hosts = parseSshHosts(existing, port);

  const items: Array<vscode.QuickPickItem & { alias?: string }> = hosts.map((h) => ({
    label: h.alias,
    description: h.hasRemoteForward ? `RemoteForward ${port} already configured` : `Add RemoteForward ${port} 127.0.0.1:${port}`,
    alias: h.alias,
  }));
  items.push({
    label: '$(add) Enter a new SSH Host alias...',
    description: 'Create a new Host block in ~/.ssh/config',
  });

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: `Select SSH host to forward local agy-byom port ${port} via RemoteForward`,
  });
  if (!picked) {
    return;
  }

  let alias = picked.alias;
  if (!alias) {
    alias = await vscode.window.showInputBox({
      prompt: 'Enter the SSH Host alias (as used in Remote-SSH, e.g. dev-server)',
      validateInput: (v) => (!v.trim() || /\s/.test(v.trim()) ? 'Enter a single SSH Host alias without spaces' : undefined),
    });
    if (!alias) {
      return;
    }
    alias = alias.trim();
  }

  const { updated, changed } = upsertRemoteForward(existing, alias, port);
  if (!changed) {
    void vscode.window.showInformationMessage(`RemoteForward ${port} 127.0.0.1:${port} is already configured for Host "${alias}".`);
    return;
  }

  fs.mkdirSync(path.dirname(sshPath), { recursive: true });
  if (fs.existsSync(sshPath)) {
    fs.copyFileSync(sshPath, `${sshPath}.agy-byom.bak`);
  }
  fs.writeFileSync(sshPath, updated, { encoding: 'utf8', mode: 0o600 });

  void vscode.window.showInformationMessage(
    `Updated ${sshPath} for Host "${alias}" with RemoteForward ${port} 127.0.0.1:${port}. Reconnect SSH if already connected.`
  );
}


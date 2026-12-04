import * as vscode from 'vscode';
import {
  checkGatewayHealth,
  DEFAULT_GATEWAY_URL,
  IDE_CLOUD_CODE_URL_KEY,
  IDE_DISABLE_ONE_LS_KEY,
  IDE_LS_ENV_KEY,
  mergeIdeLanguageServerEnv,
} from '@agy-byom-ide/core';

function getRemoteGatewayUrl(): string {
  const cfg = vscode.workspace.getConfiguration('agyByomRemote');
  return (cfg.get<string>('gatewayUrl') || DEFAULT_GATEWAY_URL).trim().replace(/\/+$/, '');
}

async function syncRemoteIdeSettings(gatewayBase: string): Promise<boolean> {
  const cfg = vscode.workspace.getConfiguration();
  const target = vscode.ConfigurationTarget.Global;
  let changed = false;

  if (cfg.get<string>(IDE_CLOUD_CODE_URL_KEY) !== gatewayBase) {
    await cfg.update(IDE_CLOUD_CODE_URL_KEY, gatewayBase, target);
    changed = true;
  }
  if (cfg.get<boolean>(IDE_DISABLE_ONE_LS_KEY) !== true) {
    await cfg.update(IDE_DISABLE_ONE_LS_KEY, true, target);
    changed = true;
  }
  const curEnv = cfg.get<Record<string, unknown>>(IDE_LS_ENV_KEY);
  const merged = mergeIdeLanguageServerEnv(curEnv, gatewayBase);
  if (JSON.stringify(curEnv || {}) !== JSON.stringify(merged.env)) {
    await cfg.update(IDE_LS_ENV_KEY, merged.env, target);
    changed = true;
  }
  return changed;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  // Only show remote bridge diagnostics when running inside a remote host (e.g. ssh-remote).
  if (!vscode.env.remoteName) {
    return;
  }

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  statusBar.command = 'agyByomRemote.checkTunnel';
  statusBar.show();
  context.subscriptions.push(statusBar);

  let promptedOffline = false;

  const refresh = async (interactive = false) => {
    const base = getRemoteGatewayUrl();
    const health = await checkGatewayHealth(base, 1500);
    if (health.online) {
      statusBar.text = '$(plug) BYOM Tunnel: Connected';
      statusBar.backgroundColor = undefined;
      statusBar.tooltip = `Remote SSH tunnel reaching local agy-byom at ${base}`;
      return true;
    }

    statusBar.text = '$(alert) BYOM Tunnel: Offline';
    statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    statusBar.tooltip = `Cannot reach ${base} from remote host (${vscode.env.remoteName}). Click to configure SSH RemoteForward.`;

    if (interactive || !promptedOffline) {
      promptedOffline = true;
      const choice = await vscode.window.showWarningMessage(
        `BYOM SSH tunnel is offline on ${vscode.env.remoteName} (${base}). Configure RemoteForward 24180 on your local SSH host?`,
        'Configure SSH Tunnel',
        'Retry'
      );
      if (choice === 'Configure SSH Tunnel') {
        await vscode.commands.executeCommand('agyByom.configureSshTunnel');
      } else if (choice === 'Retry') {
        await refresh(true);
      }
    }
    return false;
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('agyByomRemote.checkTunnel', async () => {
      const ok = await refresh(true);
      if (ok) {
        void vscode.window.showInformationMessage(`BYOM SSH tunnel is active at ${getRemoteGatewayUrl()}.`);
      }
    }),
    vscode.commands.registerCommand('agyByomRemote.syncRemoteSettings', async () => {
      const changed = await syncRemoteIdeSettings(getRemoteGatewayUrl());
      void vscode.window.showInformationMessage(
        changed
          ? 'Synced remote Antigravity IDE settings. Reload window if models do not appear yet.'
          : 'Remote Antigravity IDE settings are already in sync.'
      );
    })
  );

  const remoteCfg = vscode.workspace.getConfiguration('agyByomRemote');
  if (remoteCfg.get<boolean>('autoSyncSettings', true)) {
    void syncRemoteIdeSettings(getRemoteGatewayUrl());
  }

  await refresh(false);
  const timer = setInterval(() => {
    void refresh(false);
  }, 8000);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
}

export function deactivate(): void {
  // No-op
}


import * as vscode from 'vscode';
import { checkGatewayHealth } from '@agy-byom-ide/core';
import {
  createDesktopShortcutWindows,
  disableAlwaysOnWindowsEnv,
  enableAlwaysOnWindowsEnv,
  isCurrentIdeRouted,
  writeWindowsIdeLauncher,
} from './envSetup';
import { GatewayManager } from './gatewayManager';
import { ensureRemoteSshDefaultExtension, syncIdeSettings } from './ideSync';
import { configureSshHostTunnelInteractive } from './sshConfig';
import { ByomStudioViewProvider } from './studioView';

let activeGatewayManager: GatewayManager | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const gateway = new GatewayManager(context);
  activeGatewayManager = gateway;
  let stoppedManually = false;

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'agyByom.openStudio';
  statusBar.text = '$(sync~spin) BYOM';
  statusBar.tooltip = 'BYOM Studio for Antigravity IDE';
  statusBar.show();
  context.subscriptions.push(statusBar);

  const updateStatusBar = async () => {
    const url = gateway.getGatewayUrl();
    const h = await checkGatewayHealth(url, 1200);
    if (h.online) {
      const routed = vscode.env.remoteName || process.platform !== 'win32' || isCurrentIdeRouted(url);
      const suffix = vscode.env.remoteName ? ` (${vscode.env.remoteName})` : routed ? '' : ' (No Env)';
      statusBar.text = `$(radio-tower) BYOM: Online${suffix}`;
      statusBar.backgroundColor = undefined;
      statusBar.tooltip = routed
        ? `agy-byom gateway running at ${url} — click to open BYOM Studio`
        : `Gateway online at ${url}, but this IDE window started without CLOUD_CODE_URL. Run 'BYOM: Quick Setup' to enable always-on routing.`;
    } else {
      statusBar.text = '$(warning) BYOM: Offline';
      statusBar.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      statusBar.tooltip = 'agy-byom gateway is offline — click to open BYOM Studio or start gateway';
    }
  };

  const studioProvider = new ByomStudioViewProvider(context, gateway, () => {
    void updateStatusBar();
  });

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(ByomStudioViewProvider.viewType, studioProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  /**
   * Runs one-click onboarding: ensures IDE-managed auto-start is enabled (without OS boot startup),
   * starts the local gateway, syncs Antigravity IDE settings, registers Remote SSH auto-install,
   * and offers Windows Always-On env routing or a Desktop shortcut.
   */
  const runQuickSetup = async (interactive: boolean) => {
    const url = gateway.getGatewayUrl();
    const cfg = vscode.workspace.getConfiguration('agyByom');
    if (!cfg.get<boolean>('autoStartGateway', true)) {
      await cfg.update('autoStartGateway', true, vscode.ConfigurationTarget.Global);
    }
    stoppedManually = false;
    await gateway.uninstallBackgroundService();
    await gateway.ensureRunning(interactive);
    await syncIdeSettings(url);
    await ensureRemoteSshDefaultExtension();

    if (process.platform === 'win32') {
      const launcher = writeWindowsIdeLauncher(url);
      if (!isCurrentIdeRouted(url) && interactive) {
        const pick = await vscode.window.showInformationMessage(
          'BYOM Studio is ready. To show BYOM models when opening Antigravity IDE normally on Windows, choose a routing mode:',
          'Enable Always-On (Recommended)',
          'Create Desktop Shortcut'
        );
        if (pick === 'Enable Always-On (Recommended)') {
          await enableAlwaysOnWindowsEnv(url);
          void vscode.window.showInformationMessage(
            'Enabled Windows User Env for BYOM. Fully close Antigravity IDE once and reopen it to load BYOM models.'
          );
        } else if (pick === 'Create Desktop Shortcut') {
          const lnk = await createDesktopShortcutWindows(launcher);
          void vscode.window.showInformationMessage(`Created shortcut at ${lnk}`);
        }
      } else if (interactive) {
        void vscode.window.showInformationMessage('BYOM Quick Setup complete.');
      }
    } else if (interactive) {
      void vscode.window.showInformationMessage('BYOM Quick Setup complete.');
    }

    await updateStatusBar();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('agyByom.openStudio', async () => {
      await vscode.commands.executeCommand('workbench.view.extension.byomStudio');
    }),
    vscode.commands.registerCommand('agyByom.startGateway', async () => {
      stoppedManually = false;
      const ok = await gateway.ensureRunning(true);
      await updateStatusBar();
      if (ok) {
        void vscode.window.showInformationMessage(`agy-byom gateway is running at ${gateway.getGatewayUrl()}`);
        studioProvider.refresh();
      }
    }),
    vscode.commands.registerCommand('agyByom.stopGateway', async () => {
      stoppedManually = true;
      const stopped = gateway.stopManaged();
      await updateStatusBar();
      void vscode.window.showInformationMessage(
        stopped
          ? 'Stopped gateway process started by this IDE session.'
          : 'No IDE-managed gateway process is running (it may have been started externally).'
      );
    }),
    vscode.commands.registerCommand('agyByom.syncIdeSettings', async () => {
      const res = await syncIdeSettings(gateway.getGatewayUrl());
      const note = res.notes.length ? ` (${res.notes.join(' ')})` : '';
      if (res.changed) {
        const action = await vscode.window.showInformationMessage(
          `Synced Antigravity IDE settings to ${gateway.getGatewayUrl()}.${note} Reload window to apply.`,
          'Reload Window'
        );
        if (action === 'Reload Window') {
          await vscode.commands.executeCommand('workbench.action.reloadWindow');
        }
      } else {
        void vscode.window.showInformationMessage(`Antigravity IDE settings already in sync.${note}`);
      }
    }),
    vscode.commands.registerCommand('agyByom.configureSshTunnel', async () => {
      await configureSshHostTunnelInteractive(gateway.getPort());
    }),
    vscode.commands.registerCommand('agyByom.enableAutoSshExtension', async () => {
      const added = await ensureRemoteSshDefaultExtension();
      void vscode.window.showInformationMessage(
        added
          ? 'Added mito-agy-byom.agy-byom-ide-remote to remote.SSH.defaultExtensions.'
          : 'remote.SSH.defaultExtensions already includes mito-agy-byom.agy-byom-ide-remote.'
      );
    }),
    vscode.commands.registerCommand('agyByom.quickSetup', async () => {
      await runQuickSetup(true);
    }),
    vscode.commands.registerCommand('agyByom.enableAlwaysOnEnv', async () => {
      if (process.platform !== 'win32') {
        void vscode.window.showInformationMessage('On macOS/Linux, run `agy-byom sync-antigravity` or BYOM Quick Setup.');
        return;
      }
      await enableAlwaysOnWindowsEnv(gateway.getGatewayUrl());
      await vscode.workspace.getConfiguration('agyByom').update('autoStartGateway', true, vscode.ConfigurationTarget.Global);
      stoppedManually = false;
      await gateway.uninstallBackgroundService();
      await gateway.ensureRunning(false);
      await updateStatusBar();
      void vscode.window.showInformationMessage(
        'Always-On BYOM User Env enabled (gateway auto-starts with Antigravity IDE, not Windows startup). Fully close Antigravity IDE and reopen it to use BYOM models.'
      );
    }),
    vscode.commands.registerCommand('agyByom.disableAlwaysOnEnv', async () => {
      if (process.platform !== 'win32') {
        void vscode.window.showInformationMessage('On macOS/Linux, run `agy-byom sync-antigravity --remove`.');
        return;
      }
      await disableAlwaysOnWindowsEnv();
      void vscode.window.showInformationMessage('Removed BYOM Windows User Environment variables.');
    }),
    vscode.commands.registerCommand('agyByom.createDesktopShortcut', async () => {
      if (process.platform !== 'win32') {
        void vscode.window.showInformationMessage('Desktop shortcut helper is Windows-only.');
        return;
      }
      const launcher = writeWindowsIdeLauncher(gateway.getGatewayUrl());
      const lnk = await createDesktopShortcutWindows(launcher);
      void vscode.window.showInformationMessage(`Created Desktop shortcut: ${lnk}`);
    })
  );

  const extCfg = vscode.workspace.getConfiguration('agyByom');
  if (extCfg.get<boolean>('autoStartGateway', true)) {
    void gateway.ensureRunning(false).then(() => updateStatusBar());
  } else {
    void updateStatusBar();
  }

  if (extCfg.get<boolean>('autoSyncIdeSettings', true)) {
    void syncIdeSettings(gateway.getGatewayUrl());
  }

  if (extCfg.get<boolean>('autoRegisterRemoteExtension', true)) {
    void ensureRemoteSshDefaultExtension();
  }

  const onboardKey = 'agyByom.onboarded.v1';
  if (!context.globalState.get<boolean>(onboardKey)) {
    await context.globalState.update(onboardKey, true);
    void runQuickSetup(true);
  }

  const timer = setInterval(() => {
    void (async () => {
      const autoStart = vscode.workspace.getConfiguration('agyByom').get<boolean>('autoStartGateway', true);
      if (autoStart && !stoppedManually && !vscode.env.remoteName) {
        const h = await checkGatewayHealth(gateway.getGatewayUrl(), 1000);
        if (!h.online) {
          await gateway.ensureRunning(false);
        }
      }
      await updateStatusBar();
    })();
  }, 5000);
  context.subscriptions.push({ dispose: () => clearInterval(timer) });
}

export function deactivate(): void {
  const stopOnExit = vscode.workspace.getConfiguration('agyByom').get<boolean>('stopGatewayOnExit', true);
  if (stopOnExit) {
    activeGatewayManager?.stopManaged();
  }
}

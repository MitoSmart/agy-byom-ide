import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { proxyGatewayRequest } from '@agy-byom-ide/core';
import { GatewayManager } from './gatewayManager';

interface BridgeRequestMessage {
  type: 'byom-api';
  id: string;
  path: string;
  method?: string;
  body?: string;
}

interface BridgeConfirmMessage {
  type: 'byom-confirm';
  id: string;
  message: string;
}

export class ByomStudioViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'byomStudio.view';
  private view?: vscode.WebviewView;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly gateway: GatewayManager,
    private readonly onStatusMayHaveChanged: () => void
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')],
    };

    webviewView.webview.html = this.buildHtml();

    webviewView.webview.onDidReceiveMessage(
      async (msg: BridgeRequestMessage | BridgeConfirmMessage | { type: 'byom-start-gateway' }) => {
        if (!msg || typeof msg !== 'object') {
          return;
        }
        if (msg.type === 'byom-start-gateway') {
          await this.gateway.ensureRunning(true);
          this.onStatusMayHaveChanged();
          return;
        }
        if (msg.type === 'byom-confirm') {
          const picked = await vscode.window.showWarningMessage(
            msg.message || 'Confirm this action?',
            { modal: true },
            'Confirm'
          );
          void webviewView.webview.postMessage({
            type: 'byom-confirm-res',
            id: msg.id,
            confirmed: picked === 'Confirm',
          });
          return;
        }
        if (msg.type !== 'byom-api') {
          return;
        }

      const res = await proxyGatewayRequest(
        this.gateway.getGatewayUrl(),
        msg.path,
        msg.method || 'GET',
        msg.body
      );

      if (msg.path === '/api/overview' || msg.path === '/api/config') {
        this.onStatusMayHaveChanged();
      }

      if (msg.path === '/api/config' && (msg.method || 'GET').toUpperCase() === 'PUT' && res.ok) {
        void vscode.window
          .showInformationMessage(
            'BYOM configuration saved. Reload Antigravity IDE if newly enabled models do not appear in the model picker.',
            'Reload Window'
          )
          .then((action) => {
            if (action === 'Reload Window') {
              void vscode.commands.executeCommand('workbench.action.reloadWindow');
            }
          });
      }

      void webviewView.webview.postMessage({
        type: 'byom-api-res',
        id: msg.id,
        status: res.status,
        ok: res.ok,
        data: res.data,
      });
    }
    );
  }

  refresh(): void {
    if (this.view) {
      this.view.webview.html = this.buildHtml();
    }
  }

  private buildHtml(): string {
    const htmlPath = path.join(this.context.extensionPath, 'media', 'studio.html');
    const raw = fs.readFileSync(htmlPath, 'utf8');
    const nonce = crypto.randomBytes(16).toString('hex');

    const headInjection = `
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data: https:;" />
<style>
  :root {
    --background: var(--vscode-editor-background);
    --foreground: var(--vscode-editor-foreground);
    --card: var(--vscode-sideBar-background, var(--vscode-editor-background));
    --secondary: var(--vscode-button-secondaryBackground, rgba(128,128,128,0.16));
    --muted: var(--vscode-editorWidget-background, rgba(128,128,128,0.1));
    --secondary-foreground: var(--vscode-foreground);
    --muted-foreground: var(--vscode-descriptionForeground);
    --placeholder: var(--vscode-input-placeholderForeground);
    --border: var(--vscode-panel-border, rgba(128,128,128,0.22));
    --card-border: var(--vscode-widget-border, var(--vscode-panel-border, rgba(128,128,128,0.22)));
    --primary: var(--vscode-button-background, #007acc);
    --primary-foreground: var(--vscode-button-foreground, #ffffff);
    --error: var(--vscode-errorForeground, #f14c4c);
    --font-family: var(--vscode-font-family);
    --editor-font-family: var(--vscode-editor-font-family);
  }
  body.vscode-dark {
    color-scheme: dark;
  }
  body.vscode-light, body.vscode-high-contrast-light {
    color-scheme: light;
  }
</style>`;

    const bridgeScript = `
<script nonce="${nonce}">
(function () {
  const vscode = acquireVsCodeApi();
  const pending = new Map();
  let seq = 0;

  function syncThemeAttr() {
    const dark = document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast');
    document.documentElement.setAttribute('data-theme-override', dark ? 'dark' : 'light');
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncThemeAttr);
  } else {
    syncThemeAttr();
  }
  new MutationObserver(syncThemeAttr).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg) return;
    if (msg.type === 'byom-confirm-res') {
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      entry.resolve(!!msg.confirmed);
      return;
    }
    if (msg.type !== 'byom-api-res') return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    entry.resolve({
      ok: !!msg.ok,
      status: msg.status || 500,
      json: async () => msg.data ?? {},
    });
  });

  window.sidecar = {
    confirm(message) {
      const id = 'cfm_' + (++seq);
      return new Promise((resolve) => {
        pending.set(id, { resolve });
        vscode.postMessage({
          type: 'byom-confirm',
          id,
          message: String(message || ''),
        });
      });
    },
    fetch(apiPath, opts = {}) {
      const id = 'req_' + (++seq);
      return new Promise((resolve) => {
        pending.set(id, { resolve });
        vscode.postMessage({
          type: 'byom-api',
          id,
          path: apiPath,
          method: opts.method || 'GET',
          body: typeof opts.body === 'string' ? opts.body : undefined,
        });
      });
    },
  };
})();
</script>`;

    return raw
      .replace('<!-- BYOM_WEBVIEW_HEAD -->', headInjection)
      .replace('<!-- BYOM_WEBVIEW_BRIDGE -->', bridgeScript)
      .replace(/__NONCE__/g, nonce);
  }
}


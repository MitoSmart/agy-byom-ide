import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ChildProcess, execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { checkGatewayHealth, DEFAULT_GATEWAY_PORT, DEFAULT_GATEWAY_URL } from '@agy-byom-ide/core';

const execFileAsync = promisify(execFile);

export class GatewayManager {
  private managedChild: ChildProcess | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {}

  getGatewayUrl(): string {
    const cfg = vscode.workspace.getConfiguration('agyByom');
    const url = (cfg.get<string>('gatewayUrl') || DEFAULT_GATEWAY_URL).trim();
    return url.replace(/\/+$/, '');
  }

  getPort(): number {
    try {
      const u = new URL(this.getGatewayUrl());
      if (u.port) {
        return Number(u.port);
      }
    } catch {
      // ignore invalid URL and use default
    }
    return DEFAULT_GATEWAY_PORT;
  }

  async resolveBinaryPath(): Promise<string | undefined> {
    const cfg = vscode.workspace.getConfiguration('agyByom');
    const configured = (cfg.get<string>('binaryPath') || '').trim();
    if (configured && fs.existsSync(configured)) {
      return configured;
    }

    const binName = process.platform === 'win32' ? 'agy-byom.exe' : 'agy-byom';
    const candidates: string[] = [];

    if (process.platform === 'win32') {
      const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
      candidates.push(path.join(localAppData, 'agy-byom', 'bin', binName));
    } else {
      candidates.push(path.join(os.homedir(), '.local', 'bin', binName));
      candidates.push('/usr/local/bin/agy-byom');
    }

    candidates.push(path.join(this.context.globalStorageUri.fsPath, 'bin', binName));

    for (const c of candidates) {
      if (fs.existsSync(c)) {
        return c;
      }
    }

    try {
      const locator = process.platform === 'win32' ? 'where' : 'which';
      const { stdout } = await execFileAsync(locator, [binName]);
      const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      if (first && fs.existsSync(first)) {
        return first;
      }
    } catch {
      // not found in PATH
    }

    return undefined;
  }

  private getPlatformAssetName(): string | undefined {
    const goos =
      process.platform === 'win32'
        ? 'windows'
        : process.platform === 'darwin'
          ? 'darwin'
          : process.platform === 'linux'
            ? 'linux'
            : undefined;
    const goarch = process.arch === 'x64' ? 'amd64' : process.arch === 'arm64' ? 'arm64' : undefined;
    if (!goos || !goarch) {
      return undefined;
    }
    const ext = goos === 'windows' ? '.exe' : '';
    return `agy-byom-${goos}-${goarch}${ext}`;
  }

  /**
   * Resolves the platform-matched binary from GitHub Releases and verifies its SHA-256 checksum
   * against SHA256SUMS.txt before saving it into extension globalStorage.
   */
  async downloadBinary(): Promise<string | undefined> {
    const assetName = this.getPlatformAssetName();
    if (!assetName) {
      return undefined;
    }

    const cfg = vscode.workspace.getConfiguration('agyByom');
    const repo = (cfg.get<string>('releaseRepo') || 'MitoSmart/agy-byom-ide').trim();
    const binName = process.platform === 'win32' ? 'agy-byom.exe' : 'agy-byom';
    const destDir = path.join(this.context.globalStorageUri.fsPath, 'bin');
    const destPath = path.join(destDir, binName);

    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: `BYOM Studio: Downloading ${assetName} from GitHub Releases...`,
        cancellable: false,
      },
      async () => {
        try {
          const relRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
            headers: { 'User-Agent': 'agy-byom-ide' },
            signal: AbortSignal.timeout(15000),
          });
          if (!relRes.ok) {
            return undefined;
          }
          const rel = (await relRes.json()) as {
            assets?: Array<{ name: string; browser_download_url: string }>;
          };
          const binAsset = rel.assets?.find((a) => a.name === assetName);
          if (!binAsset) {
            return undefined;
          }
          const sumAsset = rel.assets?.find((a) => a.name === 'SHA256SUMS.txt');

          const binRes = await fetch(binAsset.browser_download_url, {
            signal: AbortSignal.timeout(60000),
          });
          if (!binRes.ok) {
            return undefined;
          }
          const buf = Buffer.from(await binRes.arrayBuffer());

          if (sumAsset) {
            const sumRes = await fetch(sumAsset.browser_download_url, {
              signal: AbortSignal.timeout(15000),
            });
            if (sumRes.ok) {
              const sumText = await sumRes.text();
              const line = sumText
                .split(/\r?\n/)
                .find((l) => l.trim().endsWith(` ${assetName}`) || l.trim().endsWith(`*${assetName}`));
              if (line) {
                const expected = line.trim().split(/\s+/)[0].toLowerCase();
                const actual = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
                if (expected && actual !== expected) {
                  void vscode.window.showErrorMessage(
                    `SHA-256 mismatch when downloading ${assetName}. Aborting for security.`
                  );
                  return undefined;
                }
              }
            }
          }

          fs.mkdirSync(destDir, { recursive: true });
          fs.writeFileSync(destPath, buf);
          if (process.platform !== 'win32') {
            fs.chmodSync(destPath, 0o755);
          }
          return destPath;
        } catch {
          return undefined;
        }
      }
    );
  }

  /**
   * Finds an existing `agy-byom` binary (Settings, standard local bin paths, globalStorage, or PATH)
   * or falls back to downloading the latest release binary automatically.
   */
  async ensureBinary(interactive = false): Promise<string | undefined> {
    const existing = await this.resolveBinaryPath();
    if (existing) {
      return existing;
    }
    const downloaded = await this.downloadBinary();
    if (downloaded) {
      return downloaded;
    }
    if (interactive) {
      const choice = await vscode.window.showWarningMessage(
        'agy-byom binary was not found and could not be downloaded automatically. Set agyByom.binaryPath in Settings.',
        'Open Settings'
      );
      if (choice === 'Open Settings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'agyByom.binaryPath');
      }
    }
    return undefined;
  }

  async installBackgroundService(): Promise<boolean> {
    const bin = await this.ensureBinary(true);
    if (!bin) {
      return false;
    }
    try {
      await execFileAsync(bin, ['install', '--sync']);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Removes any OS boot/login startup launcher (such as Windows Startup `agy-byom.vbs`,
   * macOS LaunchAgent, or Linux systemd --user unit) while preserving config.json and IDE settings.
   */
  async uninstallBackgroundService(): Promise<boolean> {
    if (process.platform === 'win32') {
      const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
      const vbsPath = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'agy-byom.vbs');
      try {
        if (fs.existsSync(vbsPath)) {
          fs.unlinkSync(vbsPath);
        }
      } catch {
        // ignore and fall through to CLI uninstall
      }
    }
    const bin = await this.resolveBinaryPath();
    if (!bin) {
      return true;
    }
    try {
      await execFileAsync(bin, ['uninstall', '--keep-settings']);
      return true;
    } catch {
      return false;
    }
  }

  async ensureRunning(interactive = false): Promise<boolean> {
    const url = this.getGatewayUrl();
    const health = await checkGatewayHealth(url, 1500);
    if (health.online) {
      return true;
    }

    const bin = await this.ensureBinary(interactive);
    if (!bin) {
      return false;
    }

    const port = this.getPort();
    const child = spawn(bin, ['serve', '--port', String(port)], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    this.managedChild = child;

    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const check = await checkGatewayHealth(url, 1000);
      if (check.online) {
        return true;
      }
    }
    return false;
  }

  stopManaged(): boolean {
    if (this.managedChild && this.managedChild.exitCode === null && !this.managedChild.killed) {
      try {
        this.managedChild.kill();
        this.managedChild = undefined;
        return true;
      } catch {
        this.managedChild = undefined;
        return false;
      }
    }
    this.managedChild = undefined;
    return false;
  }
}

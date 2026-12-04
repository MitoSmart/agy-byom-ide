import * as vscode from 'vscode';
import {
  IDE_CLOUD_CODE_URL_KEY,
  IDE_DISABLE_ONE_LS_KEY,
  IDE_LS_ENV_KEY,
  mergeIdeLanguageServerEnv,
  REMOTE_EXTENSION_ID,
  REMOTE_SSH_DEFAULT_EXTENSIONS_KEY,
} from '@agy-byom-ide/core';

export async function syncIdeSettings(gatewayBase: string): Promise<{ changed: boolean; notes: string[] }> {
  const cfg = vscode.workspace.getConfiguration();
  const target = vscode.ConfigurationTarget.Global;
  const notes: string[] = [];
  let changed = false;

  const cleanBase = gatewayBase.replace(/\/+$/, '');
  const curCloudUrl = cfg.get<string>(IDE_CLOUD_CODE_URL_KEY);
  if (curCloudUrl !== cleanBase) {
    await cfg.update(IDE_CLOUD_CODE_URL_KEY, cleanBase, target);
    changed = true;
  }

  const curDisableOneLS = cfg.get<boolean>(IDE_DISABLE_ONE_LS_KEY);
  if (curDisableOneLS !== true) {
    await cfg.update(IDE_DISABLE_ONE_LS_KEY, true, target);
    changed = true;
  }

  const curEnv = cfg.get<Record<string, unknown>>(IDE_LS_ENV_KEY);
  const merged = mergeIdeLanguageServerEnv(curEnv, cleanBase);
  if (merged.skippedCustomKey) {
    notes.push('Preserved existing custom GEMINI_API_KEY in codeiumDev.languageServerEnv.');
  }
  if (merged.skippedCustomBaseUrl) {
    notes.push('Preserved existing non-loopback GOOGLE_GEMINI_BASE_URL in codeiumDev.languageServerEnv.');
  }
  if (JSON.stringify(curEnv || {}) !== JSON.stringify(merged.env)) {
    await cfg.update(IDE_LS_ENV_KEY, merged.env, target);
    changed = true;
  }

  return { changed, notes };
}

export async function ensureRemoteSshDefaultExtension(): Promise<boolean> {
  const cfg = vscode.workspace.getConfiguration();
  const current = cfg.get<string[]>(REMOTE_SSH_DEFAULT_EXTENSIONS_KEY) || [];
  if (current.includes(REMOTE_EXTENSION_ID)) {
    return false;
  }
  await cfg.update(REMOTE_SSH_DEFAULT_EXTENSIONS_KEY, [...current, REMOTE_EXTENSION_ID], vscode.ConfigurationTarget.Global);
  return true;
}


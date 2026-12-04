export const PUBLISHER_ID = 'mito-agy-byom';
export const PUBLISHER_DISPLAY_NAME = 'Mito Agy Boym';
export const UI_EXTENSION_ID = `${PUBLISHER_ID}.agy-byom-ide`;
export const REMOTE_EXTENSION_ID = `${PUBLISHER_ID}.agy-byom-ide-remote`;

export const DEFAULT_GATEWAY_PORT = 24180;
export const DEFAULT_GATEWAY_URL = `http://127.0.0.1:${DEFAULT_GATEWAY_PORT}`;

export const IDE_CLOUD_CODE_URL_KEY = 'jetski.cloudCodeUrl';
export const IDE_LS_ENV_KEY = 'codeiumDev.languageServerEnv';
export const IDE_DISABLE_ONE_LS_KEY = 'codeiumDev.disableOneLS';
export const IDE_LOCAL_API_KEY = 'agy-byom-local';
export const REMOTE_SSH_DEFAULT_EXTENSIONS_KEY = 'remote.SSH.defaultExtensions';

export interface GatewayRouteSpec {
  target: string;
  timeoutMs?: number;
}

const ROUTE_TABLE: Record<string, GatewayRouteSpec> = {
  'GET:/api/overview': { target: '/api/v1/overview' },
  'GET:/api/config': { target: '/api/v1/config' },
  'PUT:/api/config': { target: '/api/v1/config?sync=1' },
  'POST:/api/test': { target: '/api/v1/providers/test', timeoutMs: 25000 },
  'POST:/api/test-tools': { target: '/api/v1/providers/test-tools', timeoutMs: 30000 },
  'POST:/api/models': { target: '/api/v1/providers/models' },
  'GET:/api/detect-local': { target: '/api/v1/providers/detect-local' },
  'GET:/api/chatgpt/accounts': { target: '/api/v1/chatgpt/accounts' },
  'POST:/api/chatgpt/signin': { target: '/api/v1/chatgpt/signin', timeoutMs: 30000 },
  'GET:/api/chatgpt/signin/status': { target: '/api/v1/chatgpt/signin/status' },
  'POST:/api/chatgpt/cancel': { target: '/api/v1/chatgpt/cancel' },
  'POST:/api/chatgpt/import-codex': { target: '/api/v1/chatgpt/import-codex' },
  'POST:/api/chatgpt/activate': { target: '/api/v1/chatgpt/activate' },
  'POST:/api/chatgpt/remove': { target: '/api/v1/chatgpt/remove' },
  'POST:/api/chatgpt/models': { target: '/api/v1/chatgpt/models' },
  'POST:/api/chatgpt/pool': { target: '/api/v1/chatgpt/pool' },
  'POST:/api/chatgpt/toggle': { target: '/api/v1/chatgpt/toggle' },
  'POST:/api/chatgpt/reorder': { target: '/api/v1/chatgpt/reorder' },
  'POST:/api/chatgpt/reset-cooldown': { target: '/api/v1/chatgpt/reset-cooldown' },
  'GET:/api/chatgpt/usage': { target: '/api/v1/chatgpt/usage', timeoutMs: 18000 },
  'POST:/api/chatgpt/usage': { target: '/api/v1/chatgpt/usage', timeoutMs: 18000 },
  'POST:/api/antigravity/sync': { target: '/api/v1/antigravity/sync' },
  'POST:/api/metrics/reset': { target: '/api/v1/metrics/reset' },
  'POST:/api/breaker/reset': { target: '/api/v1/breaker/reset' },
  'GET:/api/catalog': { target: '/api/v1/catalog' },
  'GET:/api/keys': { target: '/api/v1/keys' },
  'POST:/api/keys/reset': { target: '/api/v1/keys' },
};

export function resolveGatewayRoute(apiPath: string, method = 'GET'): GatewayRouteSpec | undefined {
  const cleanPath = apiPath.split('?')[0];
  return ROUTE_TABLE[`${method.toUpperCase()}:${cleanPath}`];
}

export interface GatewayProxyResponse {
  status: number;
  ok: boolean;
  data: unknown;
}

export async function proxyGatewayRequest(
  gatewayBase: string,
  apiPath: string,
  method = 'GET',
  body?: string
): Promise<GatewayProxyResponse> {
  const upper = method.toUpperCase();
  const route = resolveGatewayRoute(apiPath, upper);
  if (!route) {
    return { status: 404, ok: false, data: { error: `Unknown studio API route: ${upper} ${apiPath}` } };
  }

  const base = gatewayBase.replace(/\/+$/, '');
  const timeoutMs = route.timeoutMs ?? 20000;
  try {
    const res = await fetch(`${base}${route.target}`, {
      method: upper,
      headers: { 'Content-Type': 'application/json' },
      body: upper === 'GET' || upper === 'HEAD' ? undefined : (body ?? '{}'),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { status: res.status, ok: res.ok, data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 503,
      ok: false,
      data: { offline: true, error: message },
    };
  }
}

export interface GatewayHealth {
  online: boolean;
  uptimeSec?: number;
  error?: string;
}

export async function checkGatewayHealth(gatewayBase = DEFAULT_GATEWAY_URL, timeoutMs = 2000): Promise<GatewayHealth> {
  const base = gatewayBase.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/healthz`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      return { online: false, error: `HTTP ${res.status}` };
    }
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; uptimeSec?: number };
    return { online: body.ok !== false, uptimeSec: body.uptimeSec };
  } catch (err) {
    return { online: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

export interface EnvMergeResult {
  env: Record<string, string>;
  skippedCustomKey: boolean;
  skippedCustomBaseUrl: boolean;
}

export function mergeIdeLanguageServerEnv(
  existing: Record<string, unknown> | undefined,
  gatewayBase = DEFAULT_GATEWAY_URL
): EnvMergeResult {
  const out: Record<string, string> = {};
  if (existing) {
    for (const [k, v] of Object.entries(existing)) {
      if (typeof v === 'string') {
        out[k] = v;
      }
    }
  }

  let skippedCustomKey = false;
  let skippedCustomBaseUrl = false;

  const prevKey = out.GEMINI_API_KEY;
  if (!prevKey || prevKey === IDE_LOCAL_API_KEY) {
    out.GEMINI_API_KEY = IDE_LOCAL_API_KEY;
  } else {
    skippedCustomKey = true;
  }

  const prevBase = out.GOOGLE_GEMINI_BASE_URL;
  if (!prevBase || isLoopbackUrl(prevBase)) {
    out.GOOGLE_GEMINI_BASE_URL = gatewayBase.replace(/\/+$/, '');
  } else {
    skippedCustomBaseUrl = true;
  }

  return { env: out, skippedCustomKey, skippedCustomBaseUrl };
}

export interface SshHostEntry {
  alias: string;
  hasRemoteForward: boolean;
}

export function parseSshHosts(sshConfigText: string, port = DEFAULT_GATEWAY_PORT): SshHostEntry[] {
  const lines = sshConfigText.split(/\r?\n/);
  const hosts: SshHostEntry[] = [];
  let current: SshHostEntry | undefined;
  const forwardRe = new RegExp(`^\\s*RemoteForward\\s+${port}\\s+(127\\.0\\.0\\.1|localhost):${port}\\b`, 'i');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const hostMatch = /^Host\s+(.+)$/i.exec(trimmed);
    if (hostMatch) {
      const patterns = hostMatch[1].split(/\s+/).filter(Boolean);
      const primary = patterns.find((p) => !p.includes('*') && !p.includes('?') && !p.startsWith('!'));
      if (primary) {
        current = { alias: primary, hasRemoteForward: false };
        hosts.push(current);
      } else {
        current = undefined;
      }
      continue;
    }
    if (current && forwardRe.test(trimmed)) {
      current.hasRemoteForward = true;
    }
  }

  return hosts;
}

export function upsertRemoteForward(
  sshConfigText: string,
  hostAlias: string,
  port = DEFAULT_GATEWAY_PORT
): { updated: string; changed: boolean } {
  const eol = sshConfigText.includes('\r\n') ? '\r\n' : '\n';
  const lines = sshConfigText.length ? sshConfigText.split(/\r?\n/) : [];
  const directive = `  RemoteForward ${port} 127.0.0.1:${port}`;
  const anyForwardRe = new RegExp(`^\\s*RemoteForward\\s+${port}\\b`, 'i');

  let targetStart = -1;
  let targetEnd = lines.length;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    const hostMatch = /^Host\s+(.+)$/i.exec(trimmed);
    if (!hostMatch) {
      continue;
    }
    const tokens = hostMatch[1].split(/\s+/).filter(Boolean);
    if (targetStart >= 0) {
      targetEnd = i;
      break;
    }
    if (tokens.includes(hostAlias)) {
      targetStart = i;
    }
  }

  if (targetStart < 0) {
    const block = [`Host ${hostAlias}`, directive];
    const prefix = lines.length && lines[lines.length - 1].trim() !== '' ? [''] : [];
    const next = [...lines, ...prefix, ...block, ''].join(eol);
    return { updated: next, changed: true };
  }

  for (let i = targetStart + 1; i < targetEnd; i++) {
    if (anyForwardRe.test(lines[i])) {
      if (lines[i].trim() === directive.trim()) {
        return { updated: sshConfigText, changed: false };
      }
      const copy = [...lines];
      copy[i] = directive;
      return { updated: copy.join(eol), changed: true };
    }
  }

  let insertAt = targetEnd;
  while (insertAt > targetStart + 1 && lines[insertAt - 1].trim() === '') {
    insertAt--;
  }
  const copy = [...lines];
  copy.splice(insertAt, 0, directive);
  return { updated: copy.join(eol), changed: true };
}


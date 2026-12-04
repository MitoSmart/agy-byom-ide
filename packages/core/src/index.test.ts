import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDE_LOCAL_API_KEY,
  mergeIdeLanguageServerEnv,
  parseSshHosts,
  resolveGatewayRoute,
  upsertRemoteForward,
} from './index';

test('resolveGatewayRoute maps studio paths to /api/v1 endpoints', () => {
  assert.equal(resolveGatewayRoute('/api/overview', 'GET')?.target, '/api/v1/overview');
  assert.equal(resolveGatewayRoute('/api/config', 'PUT')?.target, '/api/v1/config?sync=1');
  assert.equal(resolveGatewayRoute('/api/test-tools', 'POST')?.timeoutMs, 30000);
  assert.equal(resolveGatewayRoute('/api/unknown', 'GET'), undefined);
});

test('resolveGatewayRoute exposes catalog and key health routes', () => {
  assert.equal(resolveGatewayRoute('/api/catalog', 'GET')?.target, '/api/v1/catalog');
  assert.equal(resolveGatewayRoute('/api/keys', 'GET')?.target, '/api/v1/keys');
  assert.equal(resolveGatewayRoute('/api/keys/reset', 'POST')?.target, '/api/v1/keys');
  assert.equal(resolveGatewayRoute('/api/catalog', 'DELETE'), undefined);
});

test('mergeIdeLanguageServerEnv preserves non-loopback user keys', () => {
  const clean = mergeIdeLanguageServerEnv({}, 'http://127.0.0.1:24180');
  assert.equal(clean.env.GEMINI_API_KEY, IDE_LOCAL_API_KEY);
  assert.equal(clean.env.GOOGLE_GEMINI_BASE_URL, 'http://127.0.0.1:24180');
  assert.equal(clean.skippedCustomKey, false);

  const custom = mergeIdeLanguageServerEnv(
    { GEMINI_API_KEY: 'AIzaRealKey', GOOGLE_GEMINI_BASE_URL: 'https://custom.example.com' },
    'http://127.0.0.1:24180'
  );
  assert.equal(custom.env.GEMINI_API_KEY, 'AIzaRealKey');
  assert.equal(custom.env.GOOGLE_GEMINI_BASE_URL, 'https://custom.example.com');
  assert.equal(custom.skippedCustomKey, true);
  assert.equal(custom.skippedCustomBaseUrl, true);
});

test('parseSshHosts and upsertRemoteForward manage RemoteForward idempotently', () => {
  const initial = [
    'Host dev-gpu',
    '  HostName 10.0.0.5',
    '  User ubuntu',
    '',
    'Host *',
    '  ServerAliveInterval 60',
  ].join('\n');

  const hosts = parseSshHosts(initial);
  assert.deepEqual(hosts, [{ alias: 'dev-gpu', hasRemoteForward: false }]);

  const first = upsertRemoteForward(initial, 'dev-gpu');
  assert.equal(first.changed, true);
  assert.match(first.updated, /RemoteForward 24180 127\.0\.0\.1:24180/);

  const second = upsertRemoteForward(first.updated, 'dev-gpu');
  assert.equal(second.changed, false);

  const parsedAfter = parseSshHosts(first.updated);
  assert.deepEqual(parsedAfter, [{ alias: 'dev-gpu', hasRemoteForward: true }]);
});


import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'plugin', 'sidecars', 'byom_studio', 'main.mjs');
const outWebview = path.join(root, 'packages', 'webview-ui', 'studio.html');
const outExtMedia = path.join(root, 'packages', 'ext-ui', 'media', 'studio.html');

const src = fs.readFileSync(srcPath, 'utf8');
const startMarker = 'const HTML = `';
const endMarker = '</html>`;';
const startIdx = src.indexOf(startMarker);
const endIdx = src.indexOf(endMarker, startIdx);

if (startIdx < 0 || endIdx < 0) {
  throw new Error('Could not locate HTML template literal in plugin/sidecars/byom_studio/main.mjs');
}

const templateDecl = src.slice(startIdx, endIdx + endMarker.length);
const sandbox = { result: '' };
vm.runInNewContext(`${templateDecl}\nresult = HTML;`, sandbox);

let html = sandbox.result;
html = html.replace('<script src="/preload.js"></script>', '<!-- BYOM_WEBVIEW_HEAD -->');
html = html.replace('<script>', '<!-- BYOM_WEBVIEW_BRIDGE -->\n<script nonce="__NONCE__">');

for (const dest of [outWebview, outExtMedia]) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html, 'utf8');
  console.log(`Synced Studio HTML -> ${path.relative(root, dest)} (${html.length} bytes)`);
}


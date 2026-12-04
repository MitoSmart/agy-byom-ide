import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const vsceEntry = path.join(root, 'node_modules', '@vscode', 'vsce', 'vsce');

for (const pkg of ['ext-remote', 'ext-ui']) {
  const cwd = path.join(root, 'packages', pkg);
  const pkgJson = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
  const outName = `${pkgJson.name}-${pkgJson.version}.vsix`;
  const outPath = path.join(distDir, outName);
  console.log(`Packaging ${outName}...`);
  execFileSync(process.execPath, [vsceEntry, 'package', '--no-dependencies', '-o', outPath], {
    cwd,
    stdio: 'inherit',
  });
}

console.log(`Done. VSIX artifacts in ${distDir}`);

// Builds the existing web app with the desktop flag into desktop/dist. The normal web build (npm run build at the
// repo root) is untouched; vite.config.ts only redirects the output when DESKTOP_BUILD=true.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(desktopDir, '..');
const result = spawnSync('npm', ['run', 'build'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, DESKTOP_BUILD: 'true' },
});
process.exit(result.status ?? 1);

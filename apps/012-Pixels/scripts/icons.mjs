// Regenerates src-tauri/icons from the vector files in docs/design/icons.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const tauri = join(root, 'node_modules/@tauri-apps/cli/tauri.js');
const source = (name) => join(root, 'docs/design/icons', `tri-p-gradient-${name}.svg`);
const out = mkdtempSync(join(tmpdir(), 'pixels-icons-'));
const icon = (...args) => execFileSync(process.execPath, [tauri, 'icon', ...args], { stdio: 'inherit' });
const keep = (from, to = from) => copyFileSync(join(out, from), join(root, 'src-tauri/icons', to));

try {
  icon(source('app'), '-o', out);
  for (const file of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.png', 'icon.icns', 'icon.ico']) keep(file);
  // The menu bar template: 36 px is 18 pt on a Retina display.
  icon(source('menubar'), '-p', '36', '-o', out);
  keep('36x36.png', 'tray.png');
} finally {
  rmSync(out, { recursive: true, force: true });
}

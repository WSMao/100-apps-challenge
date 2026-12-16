import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';

const APP_ROOT = path.resolve(__dirname, '..');
const DUMMY_KEY = 'dummy-build-key-must-not-ship-2222';

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-key-build-'));

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(workDir, { recursive: true, force: true });
});

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

describe('Gemini API Key never reaches the front end', () => {
  it('a production build with the Key set (in .env.local and the shell) contains no trace of its value', async () => {
    const envDir = path.join(workDir, 'env');
    const outDir = path.join(workDir, 'dist');
    fs.mkdirSync(envDir);
    fs.writeFileSync(path.join(envDir, '.env.local'), `GEMINI_API_KEY=${DUMMY_KEY}\n`);
    vi.stubEnv('GEMINI_API_KEY', DUMMY_KEY);

    await build({
      root: APP_ROOT,
      configFile: path.join(APP_ROOT, 'vite.config.ts'),
      envDir,
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true },
    });

    const files = filesUnder(outDir);
    expect(files.some((file) => file.endsWith('.js'))).toBe(true);
    const leaking = files.filter((file) => fs.readFileSync(file).includes(DUMMY_KEY));
    expect(leaking).toEqual([]);
  }, 180_000);

  it('front-end code never reads GEMINI_API_KEY from the environment', () => {
    const reads = /(import\.meta\.env|process\.env)\s*(\.|\[\s*['"`])\s*(VITE_)?GEMINI_API_KEY/;
    const offenders = filesUnder(path.join(APP_ROOT, 'src')).filter((file) => reads.test(fs.readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});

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

describe('the production build: no Gemini API Key, no AI test hook', () => {
  it('a production build with the Key set (in .env.local and the shell) contains no trace of its value, nor the AI test hook', async () => {
    const envDir = path.join(workDir, 'env');
    const outDir = path.join(workDir, 'dist');
    fs.mkdirSync(envDir);
    fs.writeFileSync(path.join(envDir, '.env.local'), `GEMINI_API_KEY=${DUMMY_KEY}\n`);
    vi.stubEnv('GEMINI_API_KEY', DUMMY_KEY);
    vi.stubEnv('NODE_ENV', 'production'); // as `pnpm build` runs it (Vitest sets NODE_ENV=test, which Vite reads as DEV)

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

    // The same normal production build leaves out the E2E page test hook (#249 review): only a
    // development server or the E2E build (`--mode e2e`) lets a page swap in a fake AI.
    const withHook = files.filter((file) => fs.readFileSync(file).includes('__CREATIVE_NEURO_AI__'));
    expect(withHook).toEqual([]);
  }, 180_000);
});

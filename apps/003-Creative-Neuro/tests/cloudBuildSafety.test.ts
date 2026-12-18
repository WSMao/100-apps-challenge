/**
 * What the production build ships for the cloud (#275 review): the Supabase secret key (used only by the
 * delete-account server function) appears nowhere in `dist`, and the built page carries a CSP meta that narrows
 * connect-src to the exact configured Supabase origin. Same style as aiKeyBuildSafety.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';

const APP_ROOT = path.resolve(__dirname, '..');
const DUMMY_SECRET = 'sb_secret_dummy_build_key_must_not_ship_3333';
const SUPABASE_URL = 'https://abcdwxyz.supabase.co';

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-cloud-build-'));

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

describe('the production build with Supabase configured', () => {
  it('contains no trace of the Supabase secret key, and its page narrows connect-src to the configured project', async () => {
    const envDir = path.join(workDir, 'env');
    const outDir = path.join(workDir, 'dist');
    fs.mkdirSync(envDir);
    fs.writeFileSync(
      path.join(envDir, '.env.local'),
      `SUPABASE_SECRET_KEY=${DUMMY_SECRET}\nVITE_SUPABASE_URL=${SUPABASE_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_dummy\n`
    );
    vi.stubEnv('SUPABASE_SECRET_KEY', DUMMY_SECRET);
    vi.stubEnv('VITE_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_dummy');
    vi.stubEnv('NODE_ENV', 'production');

    await build({
      root: APP_ROOT,
      configFile: path.join(APP_ROOT, 'vite.config.ts'),
      envDir,
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true },
    });

    const files = filesUnder(outDir);
    expect(files.some((file) => file.endsWith('.js'))).toBe(true);
    expect(files.filter((file) => fs.readFileSync(file).includes(DUMMY_SECRET))).toEqual([]);

    const html = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html);
    expect(meta?.[1].replaceAll('&#39;', "'")).toBe(`connect-src 'self' ${SUPABASE_URL}`);
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script')); // in force before any script
  }, 180_000);
});

import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Download } from '../../shared/api.ts';
import { plainFileName } from '../../shared/fileName.ts';
import { defaultLeap } from '../../shared/leap.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { download as downloadFrom, post, startDownload } from '../support/serviceClient.ts';

const appDir = path.resolve(import.meta.dirname, '../..');

let ytDlp: FakeYtDlp;
let home: string;
let child: ChildProcess | undefined;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'anymedia-home-'));
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'x' }), download: { files: { 'a.mp4': 'x' } } });
});
afterEach(async () => {
  await ytDlp.release();
  child?.kill('SIGKILL');
  await rm(home, { recursive: true, force: true });
});

/** `pnpm start`, with its home folder swapped for a temporary one. */
async function startApp(env: Record<string, string>): Promise<string> {
  child = spawn(process.execPath, [path.join(appDir, 'server/main.ts')], {
    env: { ...process.env, HOME: home, ANYMEDIA_PORT: '0', ANYMEDIA_YTDLP_PATH: ytDlp.path, ...env },
  });
  return new Promise((resolve, reject) => {
    let output = '';
    child!.stdout!.on('data', (chunk) => {
      output += chunk;
      const found = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) resolve(found[0]);
    });
    child!.on('exit', () => reject(new Error(`service exited early: ${output}`)));
  });
}

async function download(base: string): Promise<Download> {
  const done = await downloadFrom({ url: base });
  expect(done.status).toBe('completed');
  return done;
}

describe('where downloads are saved', () => {
  it.each<[string, string, string]>([
    ['Downloads/AnyMedia by default', '', 'Downloads/AnyMedia'],
    ['ANYMEDIA_OUTPUT_DIR, with ~ as the home folder', '~/Videos/Mine', 'Videos/Mine'],
  ])('is %s', async (_what, configured, expected) => {
    const base = await startApp({ ANYMEDIA_OUTPUT_DIR: configured });

    expect((await download(base)).filePath).toBe(path.join(home, expected, 'a.mp4'));
  });

  // Starting a whole Vite server takes seconds on a busy computer.
  it('is ANYMEDIA_OUTPUT_DIR under the development server too', { timeout: 20_000 }, async () => {
    process.env.ANYMEDIA_YTDLP_PATH = ytDlp.path;
    process.env.ANYMEDIA_OUTPUT_DIR = path.join(home, 'dev');
    process.env.ANYMEDIA_DATA_DIR = path.join(home, 'data');
    const vite = await createServer({
      root: appDir,
      configFile: path.join(appDir, 'vite.config.ts'),
      server: { port: 0, strictPort: false },
      logLevel: 'silent',
    });
    try {
      await vite.listen();
      const { port } = vite.httpServer!.address() as { port: number };

      expect((await download(`http://127.0.0.1:${port}`)).filePath).toBe(path.join(home, 'dev', 'a.mp4'));
    } finally {
      delete process.env.ANYMEDIA_YTDLP_PATH;
      delete process.env.ANYMEDIA_OUTPUT_DIR;
      delete process.env.ANYMEDIA_DATA_DIR;
      await vite.close();
    }
  });
});

describe('where history and settings are kept', () => {
  async function stopApp() {
    const exited = new Promise((resolve) => child!.on('exit', resolve));
    child!.kill('SIGTERM');
    await exited;
  }

  it.each<[string, string, string]>([
    ['Library/Application Support/AnyMedia by default', '', 'Library/Application Support/AnyMedia'],
    ['ANYMEDIA_DATA_DIR, with ~ as the home folder', '~/kept', 'kept'],
  ])('is %s, and still there after a restart', async (_what, configured, expected) => {
    const env = { ANYMEDIA_DATA_DIR: configured, ANYMEDIA_OUTPUT_DIR: '' };
    let base = await startApp(env);
    const chosen = path.join(home, 'chosen');
    await post({ url: base }, '/api/settings', { outputDir: chosen });
    await download(base);
    await stopApp();

    // A folder chosen in the app wins over the one in the environment.
    base = await startApp({ ...env, ANYMEDIA_OUTPUT_DIR: path.join(home, 'from-env') });

    expect(await (await fetch(`${base}/api/settings`)).json()).toEqual({ settings: { outputDir: chosen, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } });
    expect(await (await fetch(`${base}/api/history`)).json()).toMatchObject({
      history: [{ filePath: path.join(chosen, 'a.mp4') }],
    });
    expect((await readdir(path.join(home, expected))).sort()).toEqual(['history.json', 'settings.json']);
  });
});

describe('stopping the app', () => {
  it.each(['SIGINT', 'SIGTERM'] as const)('leaves no partial files behind on %s', async (signal) => {
    const output = path.join(home, 'out');
    await ytDlp.respond({
      stdout: JSON.stringify({ title: 'x' }),
      download: { progress: [['18', 1, 10]], hold: true },
    });
    const base = await startApp({ ANYMEDIA_OUTPUT_DIR: output });
    await startDownload({ url: base });
    await vi.waitFor(async () => expect(await readdir(output)).toHaveLength(1), 20_000);

    const exited = new Promise((resolve) => child!.on('exit', resolve));
    child!.kill(signal);
    await exited;

    expect(await readdir(output)).toEqual([]);
  });
});

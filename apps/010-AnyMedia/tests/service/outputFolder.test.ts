import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Download } from '../../shared/api.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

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
  const response = await fetch(`${base}/api/downloads`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=x' }),
  });
  const { download: started } = (await response.json()) as { download: Download };
  return vi.waitFor(async () => {
    const read = await fetch(`${base}/api/downloads/${started.id}`);
    const { download } = (await read.json()) as { download: Download };
    expect(download.status).toBe('completed');
    return download;
  }, 4000);
}

describe('where downloads are saved', () => {
  it.each<[string, string, string]>([
    ['Downloads/AnyMedia by default', '', 'Downloads/AnyMedia'],
    ['ANYMEDIA_OUTPUT_DIR, with ~ as the home folder', '~/Videos/Mine', 'Videos/Mine'],
  ])('is %s', async (_what, configured, expected) => {
    const base = await startApp({ ANYMEDIA_OUTPUT_DIR: configured });

    expect((await download(base)).filePath).toBe(path.join(home, expected, 'a.mp4'));
  });

  it('is ANYMEDIA_OUTPUT_DIR under the development server too', async () => {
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
    await fetch(`${base}/api/settings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outputDir: chosen }),
    });
    await download(base);
    await stopApp();

    // A folder chosen in the app wins over the one in the environment.
    base = await startApp({ ...env, ANYMEDIA_OUTPUT_DIR: path.join(home, 'from-env') });

    expect(await (await fetch(`${base}/api/settings`)).json()).toEqual({ settings: { outputDir: chosen } });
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
    await fetch(`${base}/api/downloads`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=x' }),
    });
    await vi.waitFor(async () => expect(await readdir(output)).toHaveLength(1), 4000);

    const exited = new Promise((resolve) => child!.on('exit', resolve));
    child!.kill(signal);
    await exited;

    expect(await readdir(output)).toEqual([]);
  });
});

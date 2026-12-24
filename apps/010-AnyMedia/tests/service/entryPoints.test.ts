import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

const appDir = path.resolve(import.meta.dirname, '../..');

let ytDlp: FakeYtDlp;
let webRoot: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'from the fake', formats: [] }) });
  webRoot = await mkdtemp(path.join(tmpdir(), 'anymedia-web-'));
  await mkdir(path.join(webRoot, 'dist/assets'), { recursive: true });
  await writeFile(path.join(webRoot, 'dist/index.html'), '<title>AnyMedia</title>');
  await writeFile(path.join(webRoot, 'dist/assets/app.js'), 'export {};');
  await writeFile(path.join(webRoot, 'secret.txt'), 'secret');
});
afterAll(async () => {
  await ytDlp.remove();
  await rm(webRoot, { recursive: true, force: true });
});

const lookUp = (base: string, headers: Record<string, string> = {}) =>
  fetch(`${base}/api/video-info`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=x' }),
  });

/** `fetch` normalises ".." away, so this sends the path exactly as written. */
const rawGet = (base: string, rawPath: string) =>
  new Promise<number>((resolve, reject) => {
    request(`${base}/`, { path: rawPath }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    })
      .on('error', reject)
      .end();
  });

describe('the started service (pnpm start)', () => {
  let child: ChildProcess;
  let base: string;

  beforeAll(async () => {
    child = spawn(process.execPath, [path.join(appDir, 'server/main.ts')], {
      env: {
        ...process.env,
        ANYMEDIA_PORT: '0',
        ANYMEDIA_YTDLP_PATH: ytDlp.path,
        ANYMEDIA_STATIC_DIR: path.join(webRoot, 'dist'),
      },
    });
    base = await new Promise((resolve, reject) => {
      let output = '';
      child.stdout!.on('data', (chunk) => {
        output += chunk;
        const found = output.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (found) resolve(found[0]);
      });
      child.on('exit', () => reject(new Error(`service exited early: ${output}`)));
    });
  });
  afterAll(() => {
    child.kill();
  });

  it('uses the configured yt-dlp', async () => {
    expect(await (await lookUp(base)).json()).toMatchObject({ video: { title: 'from the fake' } });
  });

  it('serves the built interface', async () => {
    const page = await fetch(`${base}/`);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('<title>AnyMedia</title>');

    const script = await fetch(`${base}/assets/app.js`);
    expect(script.headers.get('content-type')).toContain('text/javascript');
  });

  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%', '/missing.js'])(
    'serves nothing for %s',
    async (rawPath) => {
      expect(await rawGet(base, rawPath)).toBe(404);
    },
  );
});

describe('the development server (pnpm dev)', () => {
  let vite: ViteDevServer;
  let base: string;

  beforeAll(async () => {
    process.env.ANYMEDIA_YTDLP_PATH = ytDlp.path;
    vite = await createServer({
      root: appDir,
      configFile: path.join(appDir, 'vite.config.ts'),
      server: { port: 0, strictPort: false },
      logLevel: 'silent',
    });
    await vite.listen();
    const address = vite.httpServer!.address() as { address: string; port: number };
    expect(address.address).toBe('127.0.0.1');
    base = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => {
    delete process.env.ANYMEDIA_YTDLP_PATH;
    await vite?.close();
  });

  it('answers lookups from its own page', async () => {
    const response = await lookUp(base, { origin: base });

    expect(await response.json()).toMatchObject({ video: { title: 'from the fake' } });
  });

  it('refuses lookups from other websites', async () => {
    expect((await lookUp(base, { origin: 'https://evil.example' })).status).toBe(403);
  });
});

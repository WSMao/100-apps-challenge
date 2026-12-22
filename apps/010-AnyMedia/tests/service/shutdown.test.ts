import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

// A job runs in its own process group, so the terminal's Ctrl+C or hang-up no longer reaches it
// by itself: the service has to pass it on.

const appDir = path.resolve(import.meta.dirname, '../..');

let ytDlp: FakeYtDlp;
let workDir: string;

beforeEach(async () => {
  ytDlp = await createFakeYtDlp();
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-shutdown-'));
});
afterEach(async () => {
  await ytDlp.release();
  await ytDlp.remove();
  await rm(workDir, { recursive: true, force: true });
});

const commands = {
  'pnpm start': ['server/main.ts'],
  'pnpm dev': ['node_modules/vite/bin/vite.js', '--port', '0', '--strictPort', 'false'],
};

const sizeOf = async (file: string) => (await stat(file)).size;

describe.each(Object.entries(commands))('interrupting %s', (_name, args) => {
  it.each(['SIGINT', 'SIGHUP'] as const)('on %s, ends the download and what it started', async (signal) => {
    const beats = path.join(workDir, 'beats');
    const outputDir = path.join(workDir, 'videos');
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'a', formats: [] }), download: { helperWrites: beats, hold: true } });
    const child = spawn(process.execPath, args, {
      cwd: appDir,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NO_COLOR: '1',
        FORCE_COLOR: '0',
        ANYMEDIA_PORT: '0',
        ANYMEDIA_YTDLP_PATH: ytDlp.path,
        ANYMEDIA_OUTPUT_DIR: outputDir,
        ANYMEDIA_DATA_DIR: path.join(workDir, 'data'),
      },
    });
    const exited = new Promise((resolve) => child.on('exit', resolve));
    try {
      const base = await new Promise<string>((resolve, reject) => {
        let output = '';
        child.stdout.on('data', (chunk) => {
          output += chunk;
          const found = output.match(/http:\/\/127\.0\.0\.1:\d+/);
          if (found) resolve(found[0]);
        });
        child.on('exit', () => reject(new Error(`exited early: ${output}`)));
      });
      await fetch(`${base}/api/downloads`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: 'https://videos.test/one' }),
      });
      await vi.waitFor(async () => expect(await sizeOf(beats)).toBeGreaterThan(0), 4000);

      child.kill(signal);
      await exited;

      await new Promise((resolve) => setTimeout(resolve, 100));
      const size = await sizeOf(beats);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await sizeOf(beats)).toBe(size);
      expect(await readdir(outputDir)).toEqual([]);
    } finally {
      child.kill('SIGKILL');
    }
  }, 15_000);
});

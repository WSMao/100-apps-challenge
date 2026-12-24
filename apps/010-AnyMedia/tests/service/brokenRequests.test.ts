import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let workDir: string;
let child: ChildProcess;
let base: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
// A process of its own, as `pnpm start` runs it: what would end the app must not end the test run.
beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-broken-'));
  child = spawn(process.execPath, [path.resolve(import.meta.dirname, '../../server/main.ts')], {
    env: {
      ...process.env,
      ANYMEDIA_PORT: '0',
      ANYMEDIA_YTDLP_PATH: ytDlp.path,
      ANYMEDIA_OUTPUT_DIR: path.join(workDir, 'videos'),
      ANYMEDIA_DATA_DIR: path.join(workDir, 'data'),
    },
  });
  base = await new Promise<string>((resolve, reject) => {
    child.stdout!.on('data', (chunk) => {
      const found = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) resolve(found[0]);
    });
    child.on('exit', () => reject(new Error('service exited early')));
  });
});
afterEach(async () => {
  child.kill();
  await rm(workDir, { recursive: true, force: true });
});

/** Sends the headers and the start of a body, then hangs up. */
async function hangUpMidRequest(route: string): Promise<void> {
  const { host, port } = new URL(base);
  const socket = connect(Number(port), '127.0.0.1');
  await new Promise((resolve) => socket.once('connect', resolve));
  socket.write(`POST ${route} HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{"url":`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  socket.destroy();
  await new Promise((resolve) => setTimeout(resolve, 200));
}

describe('a request that breaks off', () => {
  it.each(['/api/video-info', '/api/downloads', '/api/settings'])('to %s does not stop the service', async (route) => {
    await hangUpMidRequest(route);

    expect(child.exitCode).toBeNull();
    expect((await fetch(`${base}/api/downloads`)).status).toBe(200);
  });
});

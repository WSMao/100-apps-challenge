import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import type { Download } from '../../shared/api.ts';
import { createFakeYtDlp, type DownloadScenario, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let outputDir: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-queue-'));
  outputDir = path.join(workDir, 'videos');
  service = await startService({ ytDlpPath: ytDlp.path, outputDir });
});
afterEach(async () => {
  await ytDlp.release();
  await service.close();
  await rm(workDir, { recursive: true, force: true });
});

const video = { title: 'Big Buck Bunny', formats: [] };
const siteHas = (download: DownloadScenario) => ytDlp.respond({ stdout: JSON.stringify(video), download });

const address = (name: string) => `https://videos.test/${name}`;

const post = (route: string, body: object = {}) =>
  fetch(`${service.url}${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const downloadOf = async (response: Response) => ((await response.json()) as { download: Download }).download;
const start = async (name: string) => downloadOf(await post('/api/downloads', { url: address(name) }));
const read = async (id: string) => downloadOf(await fetch(`${service.url}/api/downloads/${id}`));

const becomes = (id: string, status: Download['status']) =>
  vi.waitFor(async () => {
    const download = await read(id);
    expect(download.status).toBe(status);
    return download;
  }, 4000);

/** The addresses yt-dlp has been asked to download, in order. */
const downloaded = async () =>
  (await ytDlp.calls()).filter((call) => !call.includes('--dump-single-json')).map((call) => call.at(-1));

describe('the download queue', () => {
  it('runs one download at a time, in the order they were asked for', async () => {
    await siteHas({ progress: [['18', 1, 10]], files: { 'a.mp4': 'x' }, hold: true });
    const before = (await downloaded()).length;

    const first = await start('one');
    const second = await start('two');
    const third = await start('three');

    expect([first.status, second.status, third.status]).toEqual(['downloading', 'queued', 'queued']);
    await vi.waitFor(async () => expect((await read(first.id)).progress).toBe(10), 4000);
    expect((await read(second.id)).status).toBe('queued');
    expect((await downloaded()).slice(before)).toEqual([address('one')]);

    await ytDlp.release();
    for (const { id } of [first, second, third]) await becomes(id, 'completed');
    expect((await downloaded()).slice(before)).toEqual([address('one'), address('two'), address('three')]);
  });
});

const cancel = (id: string) => post(`/api/downloads/${id}/cancel`);

describe('cancelling a download', () => {
  it('takes a waiting one out of the queue without ever running it', async () => {
    await siteHas({ files: { 'a.mp4': 'x' }, hold: true });
    const before = (await downloaded()).length;
    const first = await start('one');
    const second = await start('two');
    const third = await start('three');

    const answer = await cancel(second.id);

    expect(answer.status).toBe(200);
    expect(await downloadOf(answer)).toMatchObject({ status: 'cancelled', error: null });
    await ytDlp.release();
    for (const { id } of [first, third]) await becomes(id, 'completed');
    expect((await downloaded()).slice(before)).toEqual([address('one'), address('three')]);
    expect((await read(second.id)).status).toBe('cancelled');
  });

  it('stops the running one, leaves nothing behind and moves on to the next', async () => {
    await siteHas({ progress: [['18', 1, 10]], files: { 'a.mp4': 'x' }, hold: true });
    const first = await start('one');
    const second = await start('two');
    await vi.waitFor(async () => expect((await read(first.id)).progress).toBe(10), 4000);

    const answer = await cancel(first.id);

    expect(await downloadOf(answer)).toMatchObject({ status: 'cancelled', filePath: null, error: null });
    await becomes(second.id, 'downloading');
    await ytDlp.release();
    await becomes(second.id, 'completed');
    expect(await readdir(outputDir)).toEqual(['a.mp4']);
    expect((await read(first.id)).status).toBe('cancelled');
  });

  it('also stops the processes yt-dlp started, such as ffmpeg', async () => {
    const beats = path.join(workDir, 'beats');
    await siteHas({ helperWrites: beats, hold: true });
    const { id } = await start('one');
    await vi.waitFor(async () => expect(await sizeOf(beats)).toBeGreaterThan(0), 4000);

    await cancel(id);

    await expectQuiet(beats);
  });
});

const sizeOf = async (file: string) => (await stat(file)).size;

/** Fails when something is still appending to the file. */
async function expectQuiet(file: string) {
  await new Promise((resolve) => setTimeout(resolve, 100));
  const size = await sizeOf(file);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(await sizeOf(file)).toBe(size);
}

const retry = (id: string) => post(`/api/downloads/${id}/retry`);

describe('retrying a failed download', () => {
  it('runs it again from the start and clears the old reason', async () => {
    await siteHas({ progress: [['18', 4, 10]], stderr: 'ERROR: unable to write data\n', exitCode: 1 });
    const { id } = await start('one');
    expect((await becomes(id, 'failed')).error?.message).toContain('下載失敗');
    await siteHas({ files: { 'a.mp4': 'x' }, hold: true });

    const answer = await retry(id);

    expect(answer.status).toBe(200);
    expect(await downloadOf(answer)).toMatchObject({ id, status: 'downloading', progress: 0, error: null });
    await ytDlp.release();
    expect(await becomes(id, 'completed')).toMatchObject({ filePath: path.join(outputDir, 'a.mp4'), error: null });
  });
});

describe('listing downloads', () => {
  it('gives every job of this run, in the order they were asked for', async () => {
    await siteHas({ files: { 'a.mp4': 'x' }, hold: true });
    const first = await start('one');
    const second = await start('two');

    const answer = await fetch(`${service.url}/api/downloads`);

    expect(answer.status).toBe(200);
    const { downloads } = (await answer.json()) as { downloads: Download[] };
    expect(downloads.map(({ id, url }) => [id, url])).toEqual([
      [first.id, address('one')],
      [second.id, address('two')],
    ]);
  });
});

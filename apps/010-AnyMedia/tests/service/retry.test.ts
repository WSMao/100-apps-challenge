import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import type { Download } from '../../shared/api.ts';
import { makeClip } from '../support/clips.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { getJson, postJson } from '../support/serviceClient.ts';

// The file system is the outside world here: a disk that refuses one file, once.
const disk = vi.hoisted(() => ({ refuses: null as string | null }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  const guard = <T extends (from: string, to: string, ...rest: never[]) => Promise<void>>(save: T) =>
    (async (from: string, to: string, ...rest: never[]) => {
      if (disk.refuses && to.endsWith(disk.refuses)) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
      return save(from, to, ...rest);
    }) as T;
  return { ...real, link: guard(real.link), copyFile: guard(real.copyFile) };
});

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let source: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-retry-'));
  source = await makeClip(path.join(workDir, 'source.mp4'), { seconds: 6 });
  service = await startService({ ytDlpPath: ytDlp.path, outputDir: path.join(workDir, 'out') });
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 6 }), download: { copies: { 'Clip.mp4': source } } });
});
afterEach(async () => {
  disk.refuses = null;
  await service.close();
  await rm(workDir, { recursive: true, force: true });
});

const ended = (id: string) =>
  vi.waitFor(async () => {
    const { download } = (await getJson(service, `/api/downloads/${id}`)).body as { download: Download };
    expect(['queued', 'downloading']).not.toContain(download.status);
    return download;
  }, 20_000);

describe('retrying after only some parts were saved', () => {
  it('saves the missing parts and does not save the others a second time', async () => {
    const out = path.join(workDir, 'out');
    disk.refuses = 'Clip - 2.mp4';
    const { body } = await postJson(service, '/api/downloads', {
      url: 'https://videos.test/watch',
      segments: [{ start: 0, end: 1 }, { start: 2, end: 3 }],
      output: 'separate',
    });
    const { id } = (body as { download: Download }).download;
    expect(await ended(id)).toMatchObject({ status: 'failed', error: { code: 'output_unwritable' } });
    expect(await readdir(out)).toEqual(['Clip - 1.mp4']);

    disk.refuses = null;
    await postJson(service, `/api/downloads/${id}/retry`, {});

    const files = [path.join(out, 'Clip - 1.mp4'), path.join(out, 'Clip - 2.mp4')];
    expect(await ended(id)).toMatchObject({ status: 'completed', filePath: files[0], filePaths: files });
    expect((await readdir(out)).sort()).toEqual(['Clip - 1.mp4', 'Clip - 2.mp4']);
    const { history } = (await getJson(service, '/api/history')).body as { history: { filePath: string }[] };
    expect(history.map((item) => item.filePath).sort()).toEqual(files);
  });
});

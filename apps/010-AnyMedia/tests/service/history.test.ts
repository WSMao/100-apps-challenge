import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { plainFileName } from '../../shared/fileName.ts';
import { defaultLeap } from '../../shared/leap.ts';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { download, getJson, postJson, startDownload, whenEnded } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let outputDir: string;
let dataDir: string;

const start = () => startService({ ytDlpPath: ytDlp.path, outputDir, dataDir });
const restart = async () => {
  await service.close();
  service = await start();
};

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-history-'));
  outputDir = path.join(workDir, 'videos');
  dataDir = path.join(workDir, 'data');
  service = await start();
});
afterEach(async () => {
  await service.close();
  await rm(workDir, { recursive: true, force: true });
});

const siteHas = (title: string) =>
  ytDlp.respond({ stdout: JSON.stringify({ title }), download: { files: { [`${title}.mp4`]: 'x' } } });

const history = async () => (await getJson(service, '/api/history')).body;

describe('the download history', () => {
  it('is empty before anything is downloaded', async () => {
    expect(await history()).toEqual({ history: [] });
  });

  it('lists each saved file with where it came from, newest first', async () => {
    await siteHas('First');
    await download(service, { url: 'https://www.youtube.com/watch?v=1' });
    await siteHas('Second');
    await download(service, { url: 'https://www.youtube.com/watch?v=2' });

    expect(await history()).toEqual({
      history: [
        {
          id: expect.any(String),
          title: 'Second',
          url: 'https://www.youtube.com/watch?v=2',
          filePath: path.join(outputDir, 'Second.mp4'),
          savedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/),
        },
        expect.objectContaining({ title: 'First', url: 'https://www.youtube.com/watch?v=1' }),
      ],
    });
  });
});

describe('keeping the history', () => {
  it('survives a restart and keeps growing', async () => {
    await siteHas('First');
    await download(service);
    const before = await history();

    await restart();

    expect(await history()).toEqual(before);
    await siteHas('Second');
    await download(service);
    expect(await history()).toMatchObject({ history: [{ title: 'Second' }, { title: 'First' }] });
  });

  it('loses nothing when downloads finish together', async () => {
    await siteHas('Song');

    await Promise.all(Array.from({ length: 6 }, () => download(service)));

    const { history: items } = (await history()) as { history: { filePath: string }[] };
    expect(items).toHaveLength(6);
    expect(new Set(items.map((item) => item.filePath)).size).toBe(6);
  });

  it('records nothing for a download that failed', async () => {
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'x' }), download: { exitCode: 1 } });

    expect(await download(service)).toMatchObject({ status: 'failed' });
    expect(await history()).toEqual({ history: [] });
  });
});

describe('clearing the downloads', () => {
  it('forgets what is over, for good, but keeps the files and what is still going on', async () => {
    await siteHas('Old');
    const { filePath } = await download(service);
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'New' }), download: { files: { 'New.mp4': 'x' }, hold: true } });
    const running = await startDownload(service);
    const waiting = await startDownload(service);

    const response = await postJson(service, '/api/downloads/clear', {});

    expect(response).toMatchObject({ status: 200, body: { downloads: [{ id: running.id }, { id: waiting.id }] } });
    expect(await history()).toEqual({ history: [] });
    expect(await readdir(path.dirname(filePath!))).toContain('Old.mp4');

    await ytDlp.release();
    await whenEnded(service, waiting.id);
    expect(await history()).toMatchObject({ history: [{ title: 'New' }, { title: 'New' }] });
  });
});

describe('removing one from the list', () => {
  const list = async () => (await getJson(service, '/api/downloads')).body;

  it('forgets a finished one for good and keeps its file and the others', async () => {
    await siteHas('Keep');
    await download(service);
    await siteHas('Gone');
    const { id, filePath } = await download(service);

    expect((await postJson(service, `/api/downloads/${id}/remove`, {})).status).toBe(200);

    expect(await list()).toMatchObject({ downloads: [{ title: 'Keep' }] });
    expect(await readdir(path.dirname(filePath!))).toContain('Gone.mp4');
    await restart();
    const { history: items } = (await history()) as { history: { id: string; title: string }[] };
    expect(items.map(({ title }) => title)).toEqual(['Keep']);

    // From an earlier run only the history knows it.
    expect(await postJson(service, `/api/history/${items[0]!.id}/remove`, {})).toEqual({ status: 200, body: { history: [] } });
  });

  it('leaves one that is still going on', async () => {
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'Busy' }), download: { files: { 'Busy.mp4': 'x' }, hold: true } });
    const { id } = await startDownload(service);

    await postJson(service, `/api/downloads/${id}/remove`, {});

    expect(await list()).toMatchObject({ downloads: [{ id, status: 'downloading' }] });
    await ytDlp.release();
    await whenEnded(service, id);
  });
});

describe('when the files cannot be used', () => {
  it.each(['{ not json', '{"unexpected": true}', 'null'])('starts afresh from %j and keeps the damaged file', async (damaged) => {
    await mkdir(dataDir, { recursive: true });
    await writeFile(path.join(dataDir, 'history.json'), damaged);
    await writeFile(path.join(dataDir, 'settings.json'), damaged);
    await siteHas('New');

    expect(await getJson(service, '/api/settings')).toEqual({ status: 200, body: { settings: { outputDir, titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap } } });
    expect(await download(service)).toMatchObject({ status: 'completed' });

    expect(await history()).toMatchObject({ history: [{ title: 'New' }] });
    const kept = (await readdir(dataDir)).find((name) => name.startsWith('history.json.damaged-'))!;
    expect(await readFile(path.join(dataDir, kept), 'utf8')).toBe(damaged);
  });

  it('still completes a download whose history cannot be written', async () => {
    await writeFile(dataDir, 'a file where the folder should be');
    await siteHas('Song');

    expect(await download(service)).toMatchObject({ status: 'completed', filePath: path.join(outputDir, 'Song.mp4') });
  });

  it('says so, and keeps running, when a setting cannot be saved', async () => {
    await writeFile(dataDir, 'a file where the folder should be');

    const response = await postJson(service, '/api/settings', { outputDir: path.join(workDir, 'other') });

    expect(response).toMatchObject({ status: 500, body: { error: { code: 'storage_failed' } } });
  });
});

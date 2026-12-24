import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type DownloadScenario, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { post as postTo, readDownload, startDownload, whenEnded } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let outputDir: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-out-'));
  outputDir = path.join(workDir, 'videos');
  service = await startService({ ytDlpPath: ytDlp.path, outputDir });
});
afterEach(async () => {
  await ytDlp.release();
  await service.close();
  await rm(workDir, { recursive: true, force: true });
});

const video = { title: 'Big Buck Bunny', duration: 635, formats: [{ vcodec: 'avc1', height: 1080 }] };

const siteHas = (download: DownloadScenario, dump: object = video) =>
  ytDlp.respond({ stdout: JSON.stringify(dump), download });

const post = (body: object) => postTo(service, '/api/downloads', body);
const start = (body: object = {}) => startDownload(service, body);
const read = (id: string) => readDownload(service, id);
const finished = (id: string) => whenEnded(service, id);

describe('downloading a whole video', () => {
  it('saves it as an MP4 named after the video in the output folder', async () => {
    await siteHas({ files: { 'Big Buck Bunny.mp4': 'the video' } });

    const download = await finished((await start()).id);

    expect(download).toMatchObject({
      status: 'completed',
      title: 'Big Buck Bunny',
      progress: 100,
      filePath: path.join(outputDir, 'Big Buck Bunny.mp4'),
      error: null,
    });
    expect(await readFile(path.join(outputDir, 'Big Buck Bunny.mp4'), 'utf8')).toBe('the video');
    expect(await readdir(outputDir)).toEqual(['Big Buck Bunny.mp4']);
  });
});

/** The value yt-dlp was given for an option on its latest download run. */
async function downloadOption(name: string) {
  const args = (await ytDlp.calls()).filter((call) => !call.includes('--dump-single-json')).at(-1)!;
  return args[args.indexOf(name) + 1];
}

describe('choosing the quality', () => {
  it('asks for the highest quality when none is chosen, as MP4', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    const download = await finished((await start()).id);

    expect(download.height).toBeNull();
    expect(await downloadOption('--format')).toBe('bv*+ba/b');
    expect(await downloadOption('--merge-output-format')).toBe('mp4');
    expect(await downloadOption('--remux-video')).toBe('mp4');
  });

  it('prefers H.264 and AAC, which play everywhere, without giving up resolution for them', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    await finished((await start()).id);

    expect(await downloadOption('--format-sort')).toBe('res,fps,vcodec:h264,acodec:aac');
  });

  // yt-dlp's `res` is the shorter side, and a preference: a video with only larger files, or files of unknown
  // size, still downloads.
  it('prefers the best within the chosen quality', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    const download = await finished((await start({ height: 720 })).id);

    expect(download.height).toBe(720);
    expect(await downloadOption('--format')).toBe('bv*+ba/b');
    expect(await downloadOption('--format-sort')).toBe('res:720,fps,vcodec:h264,acodec:aac');
  });

  it.each([0, -720, 1.5, '720', '720]+ba', {}])('refuses %j as a height without running yt-dlp', async (height) => {
    const before = (await ytDlp.calls()).length;

    const response = await post({ url: 'https://www.youtube.com/watch?v=x', height });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_quality' } });
    expect(await ytDlp.calls()).toHaveLength(before);
  });
});

describe('sites that serve a video in many small pieces', () => {
  it('fetches four pieces at a time', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    await finished((await start()).id);

    expect(await downloadOption('--concurrent-fragments')).toBe('4');
  });
});

describe('which ffmpeg does the merging', () => {
  it('leaves yt-dlp to find it on PATH by default', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    await finished((await start()).id);

    expect((await ytDlp.calls()).at(-1)).not.toContain('--ffmpeg-location');
  });

  it('is the configured one when ANYMEDIA_FFMPEG_PATH names it', async () => {
    await service.close();
    const configured = path.join(workDir, 'my-ffmpeg');
    await writeFile(configured, `#!${process.execPath}\n`);
    await chmod(configured, 0o755);
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: configured });
    await siteHas({ files: { 'a.mp4': 'x' } });

    await finished((await start()).id);

    expect(await downloadOption('--ffmpeg-location')).toBe(configured);
  });
});

describe('without a working ffmpeg', () => {
  // yt-dlp then leaves picture and sound apart and still says it succeeded.
  it('fails with how to install it, saving nothing', async () => {
    await service.close();
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: '/nonexistent/ffmpeg' });
    await siteHas({ formatIds: ['137', '140'], files: { 'a.f137.mp4': 'picture only', 'a.f140.m4a': 'sound only' } });

    const download = await finished((await start()).id);

    expect(download).toMatchObject({ status: 'failed', filePath: null, error: { code: 'ffmpeg_missing' } });
    expect(download.error!.message).toContain('brew install ffmpeg');
    expect(await readdir(outputDir).catch(() => [])).toEqual([]);
  });
});

describe('starting without asking the site twice', () => {
  const lookups = async () => (await ytDlp.calls()).filter((call) => call.includes('--dump-single-json')).length;
  const lookUp = (url: string) => postTo(service, '/api/video-info', { url });
  const url = 'https://www.youtube.com/watch?v=x';

  it('gives the download the details already looked up', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    await finished((await start()).id);

    expect(await ytDlp.details()).toEqual(video);
  });

  it('uses what the page looked up a moment ago', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });
    await lookUp(url);
    const before = await lookups();

    expect(await finished((await start({ url })).id)).toMatchObject({ status: 'completed', title: 'Big Buck Bunny' });

    expect(await lookups()).toBe(before);
  });

  it('has its title from the start, also a second time', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });
    await lookUp(url);

    expect(await start({ url })).toMatchObject({ title: 'Big Buck Bunny' });
    expect(await start({ url })).toMatchObject({ status: 'queued', title: 'Big Buck Bunny' });
  });

  it('gets its title while waiting, once the page has looked the video up', async () => {
    await siteHas({ files: { 'a.mp4': 'x' }, hold: true });
    await start({ url: 'https://videos.test/first' });
    const waiting = await start({ url });
    expect(waiting).toMatchObject({ status: 'queued', title: null });

    await lookUp(url);

    expect(await readDownload(service, waiting.id)).toMatchObject({ status: 'queued', title: 'Big Buck Bunny' });
    await ytDlp.release();
    await finished(waiting.id);
  });

  it('looks up again for another video', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });
    await lookUp('https://www.youtube.com/watch?v=other');
    const before = await lookups();

    await finished((await start({ url })).id);

    expect(await lookups()).toBe(before + 1);
  });

  it('looks up again when the details have grown old, as their addresses expire', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });
    await lookUp(url);
    const before = await lookups();
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now + 11 * 60_000);

    await finished((await start({ url })).id);
    clock.mockRestore();

    expect(await lookups()).toBe(before + 1);
  });

  it('looks up again when retrying', async () => {
    await siteHas({ stderr: 'ERROR: HTTP Error 403\n', exitCode: 1 });
    await lookUp(url);
    const before = await lookups();
    const { id } = await start({ url });
    expect((await finished(id)).status).toBe('failed');
    await siteHas({ files: { 'a.mp4': 'x' } });

    await postTo(service, `/api/downloads/${id}/retry`);

    expect((await finished(id)).status).toBe('completed');
    expect(await lookups()).toBe(before + 1);
  });
});

describe('showing the speed', () => {
  it('reports it while downloading and drops it afterwards', async () => {
    await siteHas({ progress: [['18', 250, 1000, 3_250_000]], files: { 'a.mp4': 'x' }, hold: true });
    const { id } = await start();

    await vi.waitFor(async () => expect((await read(id)).bytesPerSecond).toBe(3_250_000), 20_000);

    await ytDlp.release();
    expect((await finished(id)).bytesPerSecond).toBeNull();
  });

  it('has none while yt-dlp does not know it', async () => {
    await siteHas({ progress: [['18', 250, 1000]], hold: true });
    const { id } = await start();

    await vi.waitFor(async () => expect((await read(id)).progress).toBe(25), 20_000);
    expect((await read(id)).bytesPerSecond).toBeNull();
  });
});

describe('showing progress', () => {
  const progressReaches = (id: string, percent: number) =>
    vi.waitFor(async () => expect(await read(id)).toMatchObject({ status: 'downloading', progress: percent }), 20_000);

  it('reports how far a running download has come', async () => {
    await siteHas({ formatIds: ['18'], progress: [['18', 250, 1000]], files: { 'a.mp4': 'x' }, hold: true });
    const { id } = await start();

    await progressReaches(id, 25);

    await ytDlp.release();
    expect((await finished(id)).progress).toBe(100);
  });

  it('counts video and audio as halves of one download, never going backwards', async () => {
    await siteHas({
      formatIds: ['137', '140'],
      progress: [['137', 1000, 1000], ['140', 500, 1000], ['140', 100, 1000]],
      hold: true,
    });
    const { id } = await start();

    await progressReaches(id, 75);
  });

  it('stays below 100 until the file is saved', async () => {
    await siteHas({ formatIds: ['18'], progress: [['18', 1000, 1000]], hold: true });
    const { id } = await start();

    await progressReaches(id, 99);
  });
});

describe('keeping earlier downloads', () => {
  const saved = (name: string) => readFile(path.join(outputDir, name), 'utf8');

  it('numbers a new file instead of replacing one with the same name', async () => {
    await mkdir(outputDir);
    await writeFile(path.join(outputDir, 'Song.mp4'), 'mine');
    await siteHas({ files: { 'Song.mp4': 'first' } });

    const first = await finished((await start()).id);
    await siteHas({ files: { 'Song.mp4': 'second' } });
    const second = await finished((await start()).id);

    expect(first.filePath).toBe(path.join(outputDir, 'Song (2).mp4'));
    expect(second.filePath).toBe(path.join(outputDir, 'Song (3).mp4'));
    expect([await saved('Song.mp4'), await saved('Song (2).mp4'), await saved('Song (3).mp4')]).toEqual([
      'mine',
      'first',
      'second',
    ]);
  });

  it('keeps both when two downloads of the same name finish together', async () => {
    await siteHas({ files: { 'Song.mp4': 'x' } });

    const ids = [(await start()).id, (await start()).id];
    const paths = await Promise.all(ids.map(async (id) => (await finished(id)).filePath));

    expect(paths.sort()).toEqual([path.join(outputDir, 'Song (2).mp4'), path.join(outputDir, 'Song.mp4')]);
  });
});

describe('when a download cannot succeed', () => {
  it('says why and leaves nothing behind', async () => {
    await siteHas({ files: { 'a.mp4.part': 'half' }, stderr: 'ERROR: unable to write data\n', exitCode: 1 });

    const download = await finished((await start()).id);

    expect(download).toMatchObject({ status: 'failed', filePath: null, error: { code: 'download_failed' } });
    expect(download.error!.message).toContain('下載失敗');
    expect(await readdir(outputDir)).toEqual([]);
  });

  it('keeps the specific reason when yt-dlp gives one', async () => {
    await siteHas({ stderr: 'ERROR: [youtube] x: Sign in to confirm your age\n', exitCode: 1 });

    expect((await finished((await start()).id)).error?.code).toBe('login_required');
  });

  it('fails when yt-dlp finishes without producing an MP4', async () => {
    await siteHas({ files: { 'a.webm': 'x' } });

    const download = await finished((await start()).id);

    expect(download).toMatchObject({ status: 'failed', error: { code: 'download_failed' } });
    expect(await readdir(outputDir)).toEqual([]);
  });

  it.each([
    ['a playlist', { _type: 'playlist', entries: [] }, 'unsupported_url'],
    ['a live stream', { title: 'Live', is_live: true }, 'unavailable'],
  ])('does not start downloading %s', async (_what, dump, code) => {
    await siteHas({ files: { 'a.mp4': 'x' } }, dump);
    const before = (await ytDlp.calls()).length;

    const download = await finished((await start()).id);

    expect(download).toMatchObject({ status: 'failed', error: { code } });
    expect((await ytDlp.calls()).slice(before)).toHaveLength(1);
  });

  it('reports an output folder that cannot be created', async () => {
    await writeFile(outputDir, 'a file where the folder should be');
    await siteHas({ files: { 'a.mp4': 'x' } });

    const download = await finished((await start()).id);

    expect(download).toMatchObject({ status: 'failed', error: { code: 'output_unwritable' } });
  });

  it('refuses a bad address at once', async () => {
    const response = await post({ url: 'file:///etc/passwd' });

    expect(response.status).toBe(400);
  });

  it('answers 404 for a download it does not know', async () => {
    expect((await fetch(`${service.url}/api/downloads/nope`)).status).toBe(404);
  });
});

describe('closing the service', () => {
  it('stops a running download and removes its partial files before it returns', async () => {
    await siteHas({ progress: [['18', 1, 10]], files: { 'a.mp4': 'x' }, hold: true });
    const { id } = await start();
    await vi.waitFor(async () => expect((await read(id)).progress).toBe(10), 20_000);

    await service.close();

    expect(await readdir(outputDir)).toEqual([]);
    await ytDlp.release();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await readdir(outputDir)).toEqual([]);
    service = await startService({ ytDlpPath: ytDlp.path, outputDir });
  });
});

describe('staying inside the output folder', () => {
  it('never publishes a link that points elsewhere', async () => {
    const outside = path.join(workDir, 'secret.mp4');
    await writeFile(outside, 'secret');
    await siteHas({ links: { 'a.mp4': outside } });

    const download = await finished((await start()).id);

    expect(download).toMatchObject({ status: 'failed', filePath: null });
    expect(await readdir(outputDir)).toEqual([]);
  });

  it.each([
    ['..⧸..⧸evil.mp4', '⧸..⧸evil.mp4'],
    ['...mp4', 'video.mp4'],
  ])('does not save "%s" as a hidden file', async (produced, expected) => {
    await siteHas({ files: { [produced]: 'x' } });

    expect((await finished((await start()).id)).filePath).toBe(path.join(outputDir, expected));
  });

  it('ignores any file name or folder the request asks for', async () => {
    await siteHas({ files: { 'a.mp4': 'x' } });

    const download = await finished(
      (await start({ outputDir: workDir, fileName: '../escaped.mp4', filePath: '/tmp/escaped.mp4' })).id,
    );

    expect(download.filePath).toBe(path.join(outputDir, 'a.mp4'));
    expect(await readdir(workDir)).toEqual(['videos']);
  });
});

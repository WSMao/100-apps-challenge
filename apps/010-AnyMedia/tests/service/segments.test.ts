import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import type { Download } from '../../shared/api.ts';
import { betweenKeyframeHashes, colourAt, makeClip, makeColourClip, probe, videoPacketHashes } from '../support/clips.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { getJson, postJson } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let clips: string;
let source: string;
let outputDir: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  clips = await mkdtemp(path.join(tmpdir(), 'anymedia-segments-clips-'));
  // Red for 0–3 s, green for 3–6 s, blue for 6–10 s.
  source = await makeColourClip(path.join(clips, 'source.mp4'), [['red', 3], ['lime', 3], ['blue', 4]]);
});
afterAll(async () => {
  await ytDlp.remove();
  await rm(clips, { recursive: true, force: true });
});
beforeEach(async () => {
  outputDir = await mkdtemp(path.join(tmpdir(), 'anymedia-segments-'));
  service = await startService({ ytDlpPath: ytDlp.path, outputDir });
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 10 }), download: { copies: { 'Clip.mp4': source } } });
});
afterEach(async () => {
  await service.close();
  await rm(outputDir, { recursive: true, force: true });
});

const post = (body: object) => postJson(service, '/api/downloads', { url: 'https://videos.test/watch', ...body });

async function download(body: object): Promise<Download> {
  const started = await post(body);
  expect(started.status).toBe(202);
  const { id } = (started.body as { download: Download }).download;
  return vi.waitFor(async () => {
    const { download } = (await getJson(service, `/api/downloads/${id}`)).body as { download: Download };
    expect(['queued', 'downloading']).not.toContain(download.status);
    return download;
  }, 20_000);
}

const frames = async (file: string) => (await probe(file)).streams.find((s) => s.codec_type === 'video')!.nb_read_frames;

describe('several segments in one file', () => {
  it('joins them in the order given, which need not be the order in the video', async () => {
    const done = await download({ segments: [{ start: 6.4, end: 8 }, { start: 1, end: 2.4 }] });

    expect(done).toMatchObject({ status: 'completed', progress: 100 });
    expect(done.filePath).toBe(path.join(outputDir, 'Clip.mp4'));
    expect(await readdir(outputDir)).toEqual(['Clip.mp4']);
    expect((await probe(done.filePath!)).duration).toBeCloseTo(3, 1);
    // 1.6 and 1.4 seconds at 25 frames a second.
    expect(await frames(done.filePath!)).toBe('75');
    expect([await colourAt(done.filePath!, 0.5), await colourAt(done.filePath!, 2.3)]).toEqual(['blue', 'red']);
  });

  it('keeps its length and sound in step over many joins', async () => {
    const segments = Array.from({ length: 12 }, (_, i) => ({ start: i * 0.8, end: i * 0.8 + 0.52 }));

    const done = await download({ segments });

    expect(done.status).toBe('completed');
    // Twelve times 13 frames.
    expect(await frames(done.filePath!)).toBe('156');
    expect((await probe(done.filePath!)).duration).toBeCloseTo(6.24, 0);
  });

  it('keeps 10-bit colour tagged for Apple players', async () => {
    const deep = await makeClip(path.join(clips, 'deep.mp4'), { seconds: 4, video: ['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le'] });
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 4 }), download: { copies: { 'Clip.mp4': deep } } });

    const done = await download({ segments: [{ start: 0, end: 1 }, { start: 2, end: 3 }] });

    const video = (await probe(done.filePath!)).streams.find((s) => s.codec_type === 'video')!;
    expect(video).toMatchObject({ codec_name: 'hevc', codec_tag_string: 'hvc1', pix_fmt: 'yuv420p10le', nb_read_frames: '50' });
  });
});

describe('one file per segment', () => {
  const two = { segments: [{ start: 6.4, end: 8 }, { start: 1, end: 2.4 }], output: 'separate' };

  it('saves each as its own file, numbered in the order given', async () => {
    const done = await download(two);

    const first = path.join(outputDir, 'Clip - 1.mp4');
    const second = path.join(outputDir, 'Clip - 2.mp4');
    expect(done).toMatchObject({ status: 'completed', progress: 100, output: 'separate', filePaths: [first, second] });
    expect(done.filePath).toBe(first);
    expect((await readdir(outputDir)).sort()).toEqual(['Clip - 1.mp4', 'Clip - 2.mp4']);
    expect([await frames(first), await frames(second)]).toEqual(['40', '35']);
    expect((await probe(first)).duration).toBeCloseTo(1.6, 1);
    expect((await probe(second)).duration).toBeCloseTo(1.4, 1);
    expect([await colourAt(first, 0.5), await colourAt(second, 0.5)]).toEqual(['blue', 'red']);
    const { history } = (await getJson(service, '/api/history')).body as { history: { filePath: string }[] };
    expect(history.map((entry) => entry.filePath).sort()).toEqual([first, second]);
  });

  it('never overwrites a file already there', async () => {
    await download(two);

    const again = await download(two);

    expect(again.filePaths).toEqual([path.join(outputDir, 'Clip - 1 (2).mp4'), path.join(outputDir, 'Clip - 2 (2).mp4')]);
    expect(await readdir(outputDir)).toHaveLength(4);
  });

  it('keeps the plain name when there is only one segment', async () => {
    const done = await download({ segments: [{ start: 1, end: 2 }], output: 'separate' });

    expect(done.filePaths).toEqual([path.join(outputDir, 'Clip.mp4')]);
  });

  it('saves nothing when one of the segments is outside the video', async () => {
    const done = await download({ segments: [{ start: 1, end: 2 }, { start: 9, end: 12 }], output: 'separate' });

    expect(done).toMatchObject({ status: 'failed', filePaths: [], error: { code: 'invalid_segment' } });
    expect(await readdir(outputDir)).toEqual([]);
  });
});

describe('choosing the output', () => {
  it('is one file unless asked otherwise', async () => {
    const done = await download({ segments: [{ start: 1, end: 2 }] });

    expect(done).toMatchObject({ output: 'merged', filePaths: [path.join(outputDir, 'Clip.mp4')] });
  });

  it('refuses an output it does not know', async () => {
    const before = (await ytDlp.calls()).length;

    const { status, body } = await post({ segments: [{ start: 1, end: 2 }], output: 'zip' });

    expect(status).toBe(400);
    expect(body).toMatchObject({ error: { code: 'invalid_output' } });
    expect(await ytDlp.calls()).toHaveLength(before);
  });
});

/** An ffmpeg that finishes the first cut, then gets a quarter of the way through the second and stops there. */
async function ffmpegStuckOnSecondCut(): Promise<string> {
  const file = path.join(clips, 'stuck-ffmpeg');
  await writeFile(
    file,
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '-version') process.exit(0);
if (!args.includes('-progress')) process.exit(1);
fs.writeFileSync(args.at(-1), 'part');
if (!args.at(-1).endsWith('1.mp4')) {
  process.stdout.write('out_time_us=1000000\\nprogress=continue\\n');
  setInterval(() => {}, 1000);
}
`,
  );
  await chmod(file, 0o755);
  return file;
}

describe('while cutting the second of two segments', () => {
  it('counts progress by length, and cancelling leaves nothing, not even the finished first one', async () => {
    await service.close();
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: await ffmpegStuckOnSecondCut() });
    const { body } = await post({ segments: [{ start: 0, end: 2 }, { start: 3, end: 7 }], output: 'separate' });
    const { id } = (body as { download: Download }).download;

    // Half for the download, then 3 of the 6 seconds.
    await vi.waitFor(async () => {
      const { download } = (await getJson(service, `/api/downloads/${id}`)).body as { download: Download };
      expect(download).toMatchObject({ status: 'downloading', progress: 75 });
    }, 4000);
    const cancelled = await postJson(service, `/api/downloads/${id}/cancel`, {});

    expect(cancelled.body).toMatchObject({ download: { status: 'cancelled', filePaths: [] } });
    expect(await readdir(outputDir)).toEqual([]);
  });
});

describe('several segments in fast mode', () => {
  let keyed: string;
  // A keyframe every second, so a copy can start at whole seconds.
  beforeAll(async () => {
    keyed = await makeColourClip(path.join(clips, 'keyed.mp4'), [['red', 3], ['lime', 3], ['blue', 4]], { keyframes: 25 });
  });
  beforeEach(() =>
    ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 10 }), download: { copies: { 'Clip.mp4': keyed } } }),
  );

  const segments = [{ start: 7, end: 9 }, { start: 1, end: 2 }];

  /** How many of the file's video frames were not copied from the source. */
  async function reencoded(file: string): Promise<number> {
    const original = new Set(await videoPacketHashes(keyed));
    return (await videoPacketHashes(file)).filter((hash) => !original.has(hash)).length;
  }

  it('joins the copied parts into one file, in order, without re-encoding', async () => {
    const done = await download({ segments, cutMode: 'fast' });

    expect(done).toMatchObject({ status: 'completed', cutMode: 'fast', output: 'merged' });
    expect(done.filePaths).toEqual([path.join(outputDir, 'Clip.mp4')]);
    expect((await probe(done.filePath!)).duration).toBeCloseTo(3, 0);
    expect([await colourAt(done.filePath!, 0.5), await colourAt(done.filePath!, 2.5)]).toEqual(['blue', 'red']);
    const original = new Set(await betweenKeyframeHashes(keyed));
    const joined = await betweenKeyframeHashes(done.filePath!);
    // Three seconds, less the keyframes.
    expect(joined.length).toBeGreaterThan(60);
    expect(joined.filter((hash) => !original.has(hash))).toEqual([]);
  });

  it('saves each copied part as its own file', async () => {
    const done = await download({ segments, cutMode: 'fast', output: 'separate' });

    expect(done.filePaths).toEqual([path.join(outputDir, 'Clip - 1.mp4'), path.join(outputDir, 'Clip - 2.mp4')]);
    const [first, second] = done.filePaths as [string, string];
    expect((await probe(first)).duration).toBeCloseTo(2, 0);
    expect((await probe(second)).duration).toBeCloseTo(1, 0);
    expect([await colourAt(first, 0.5), await colourAt(second, 0.5)]).toEqual(['blue', 'red']);
    expect([await reencoded(first), await reencoded(second)]).toEqual([0, 0]);
  });

  it('keeps the mode, the output and the segments when a failed one is retried', async () => {
    await ytDlp.respond({
      stdout: JSON.stringify({ title: 'Clip', duration: 10 }),
      download: { stderr: 'ERROR: unable to write data\n', exitCode: 1 },
    });
    const failed = await download({ segments, cutMode: 'fast', output: 'separate' });
    expect(failed.status).toBe('failed');
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 10 }), download: { copies: { 'Clip.mp4': keyed } } });

    await postJson(service, `/api/downloads/${failed.id}/retry`, {});

    const done = await vi.waitFor(async () => {
      const { download } = (await getJson(service, `/api/downloads/${failed.id}`)).body as { download: Download };
      expect(download.status).toBe('completed');
      return download;
    }, 20_000);
    expect(done).toMatchObject({ segments, cutMode: 'fast', output: 'separate' });
    expect(done.filePaths).toHaveLength(2);
    expect(await reencoded(done.filePaths[0]!)).toBe(0);
  });
});

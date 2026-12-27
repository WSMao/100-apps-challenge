import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import type { Download } from '../../shared/api.ts';
import { makeClip, probe, videoPacketHashes } from '../support/clips.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { download as downloadFrom, downloadOf, getJson, post as postTo, readDownload } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let clips: string;
let source: string;
let outputDir: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  clips = await mkdtemp(path.join(tmpdir(), 'anymedia-clips-'));
  // Only one keyframe, at 0: a cut that did not re-encode would miss the asked point.
  source = await makeClip(path.join(clips, 'source.mp4'));
});
afterAll(async () => {
  await ytDlp.remove();
  await rm(clips, { recursive: true, force: true });
});
beforeEach(async () => {
  outputDir = await mkdtemp(path.join(tmpdir(), 'anymedia-cut-'));
  service = await startService({ ytDlpPath: ytDlp.path, outputDir });
});
afterEach(async () => {
  await service.close();
  await rm(outputDir, { recursive: true, force: true });
});

const siteHas = (file: string, duration: number | undefined = 10) =>
  ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration }), download: { copies: { 'Clip.mp4': file } } });

const post = (body: object) => postTo(service, '/api/downloads', { url: 'https://videos.test/watch', ...body });
const download = (body: object) => downloadFrom(service, { url: 'https://videos.test/watch', ...body }, 15_000);

describe('downloading one segment', () => {
  it('saves only the part between the two times, cut where asked', async () => {
    await siteHas(source);

    const done = await download({ segments: [{ start: 2.4, end: 5.6 }] });

    expect(done).toMatchObject({ status: 'completed', progress: 100, segments: [{ start: 2.4, end: 5.6 }] });
    expect(done.filePath).toBe(path.join(outputDir, 'Clip.mp4'));
    expect(await readdir(outputDir)).toEqual(['Clip.mp4']);
    const { duration, streams } = await probe(done.filePath!);
    expect(duration).toBeCloseTo(3.2, 1);
    // 3.2 seconds at 25 frames a second.
    expect(streams.find((s) => s.codec_type === 'video')!.nb_read_frames).toBe('80');
  });
});

const downloadRuns = async () => (await ytDlp.calls()).filter((call) => !call.includes('--dump-single-json')).length;

describe('a segment that cannot be cut', () => {
  it.each([
    ['ends before it starts', [{ start: 5, end: 2 }]],
    ['has no length', [{ start: 5, end: 5 }]],
    ['starts before the video', [{ start: -1, end: 5 }]],
    ['has text for a time', [{ start: '1', end: '5' }]],
    ['is missing', [null]],
    ['is not in a list', { start: 1, end: 5 }],
  ])('is refused at once when it %s', async (_what, segments) => {
    const before = (await ytDlp.calls()).length;

    const response = await post({ segments });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_segment' } });
    expect(await ytDlp.calls()).toHaveLength(before);
  });

  it('fails without downloading when it ends after the video does', async () => {
    await siteHas(source);
    const before = await downloadRuns();

    const done = await download({ segments: [{ start: 2, end: 11 }] });

    expect(done).toMatchObject({ status: 'failed', error: { code: 'invalid_segment' } });
    expect(done.error!.message).toContain('超出影片長度');
    expect(await downloadRuns()).toBe(before);
  });

  it.each([
    ['starts after the end', { start: 12, end: 15 }],
    ['ends well after the end', { start: 2, end: 15 }],
  ])('is caught from the file itself when the site gives no length and it %s', async (_what, segment) => {
    await siteHas(source, undefined);

    const done = await download({ segments: [segment] });

    expect(done).toMatchObject({ status: 'failed', error: { code: 'invalid_segment' } });
    expect(done.error!.message).toContain('超出影片長度');
    expect(await readdir(outputDir)).toEqual([]);
  });

  it('is cut to the real end when the site rounded the length up', async () => {
    await siteHas(source, 11);

    const done = await download({ segments: [{ start: 8, end: 10.5 }] });

    expect(done.status).toBe('completed');
    expect((await probe(done.filePath!)).duration).toBeCloseTo(2, 1);
  });
});

describe('the saved clip plays in QuickTime and keeps its quality', () => {
  const cut = async (name: string, options: Parameters<typeof makeClip>[1]) => {
    await siteHas(await makeClip(path.join(clips, name), { seconds: 3, ...options }));
    const done = await download({ segments: [{ start: 1, end: 2 }] });
    expect(done.status).toBe('completed');
    const { streams } = await probe(done.filePath!);
    return {
      video: streams.find((s) => s.codec_type === 'video')!,
      audio: streams.find((s) => s.codec_type === 'audio'),
    };
  };

  it('is H.264 and AAC at the source size', async () => {
    const { video, audio } = await cut('plain.mp4', { size: '1280x720' });

    expect(video).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', width: 1280, height: 720 });
    expect(audio).toMatchObject({ codec_name: 'aac' });
  });

  it('re-encodes a codec QuickTime cannot play', async () => {
    const { video } = await cut('vp9.mp4', { video: ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv444p'] });

    expect(video).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p' });
  });

  it('keeps 10-bit colour, as HEVC tagged for Apple players', async () => {
    const { video } = await cut('deep.mp4', { video: ['-c:v', 'libx265', '-pix_fmt', 'yuv420p10le'] });

    expect(video).toMatchObject({ codec_name: 'hevc', codec_tag_string: 'hvc1', pix_fmt: 'yuv420p10le' });
  });

  it('handles an odd frame size without scaling the picture', async () => {
    const { video } = await cut('odd.mp4', { size: '161x121', video: ['-c:v', 'libx264', '-pix_fmt', 'yuv444p'] });

    expect(video).toMatchObject({ width: 162, height: 122 });
  });

  it('works for a video without sound', async () => {
    const { video, audio } = await cut('silent.mp4', { audio: false });

    expect(video.codec_name).toBe('h264');
    expect(audio).toBeUndefined();
  });
});

/** An ffmpeg that reports being a quarter of the way through a cut, then never finishes. */
async function stuckFfmpeg(): Promise<string> {
  const file = path.join(clips, 'stuck-ffmpeg');
  await writeFile(
    file,
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
if (args[0] === '-version') process.exit(0);
if (!args.includes('-progress')) process.exit(1);
fs.writeFileSync(args.at(-1), 'half');
process.stdout.write('out_time_us=1000000\\nprogress=continue\\n');
setInterval(() => {}, 1000);
`,
  );
  await chmod(file, 0o755);
  return file;
}

describe('while ffmpeg is cutting', () => {
  async function startStuck() {
    await service.close();
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: await stuckFfmpeg() });
    await ytDlp.respond({
      stdout: JSON.stringify({ title: 'Clip', duration: 10 }),
      download: { progress: [['18', 1000, 1000]], copies: { 'Clip.mp4': source } },
    });
    const { id } = await downloadOf(await post({ segments: [{ start: 1, end: 5 }] }));
    const read = () => readDownload(service, id);
    return read;
  }

  it('counts the download as the first half and the cut as the second', async () => {
    const read = await startStuck();

    // A quarter of the 4-second segment is done.
    await vi.waitFor(async () => expect(await read()).toMatchObject({ status: 'downloading', stage: 'cutting', progress: 62 }), 20_000);
  });

  it('can be cancelled, leaving nothing behind', async () => {
    const read = await startStuck();
    await vi.waitFor(async () => expect((await read()).progress).toBe(62), 20_000);

    const response = await postTo(service, `/api/downloads/${(await read()).id}/cancel`);

    expect((await downloadOf(response)).status).toBe('cancelled');
    expect(await readdir(outputDir)).toEqual([]);
  });

  it('can be shut down, leaving nothing behind', async () => {
    const read = await startStuck();
    await vi.waitFor(async () => expect((await read()).progress).toBeGreaterThan(50), 20_000);

    await service.close();

    expect(await readdir(outputDir)).toEqual([]);
    service = await startService({ ytDlpPath: ytDlp.path, outputDir });
  });
});

describe("when the Mac's video chip gives up halfway", () => {
  it('cuts every part again without it, so the joined video is not a mix', async () => {
    await service.close();
    const flaky = path.join(clips, 'flaky-ffmpeg');
    // Its second use of the chip fails.
    await writeFile(
      flaky,
      `#!/bin/sh\ncase "$*" in *videotoolbox*) if [ -e "$0.used" ]; then exit 1; fi; touch "$0.used";; esac\nexec ffmpeg "$@"\n`,
    );
    await chmod(flaky, 0o755);
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: flaky });
    await siteHas(source);

    const done = await download({ segments: [{ start: 1, end: 2 }, { start: 4, end: 5 }] });

    expect(done.status).toBe('completed');
    const { streams } = await probe(done.filePath!);
    const video = streams.find((s) => s.codec_type === 'video')!;
    expect(video).toMatchObject({ codec_name: 'h264', nb_read_frames: '50' });
    // x264 signs its work in the stream itself.
    expect((await readFile(done.filePath!)).toString('latin1').match(/x264 - core/g)).toHaveLength(2);
  });
});

describe('when ffmpeg cannot cut', () => {
  it('says so and leaves nothing behind', async () => {
    await service.close();
    // Runs well enough to say its version, then fails at everything else.
    const broken = path.join(clips, 'broken-ffmpeg');
    await writeFile(broken, `#!${process.execPath}\nprocess.exit(process.argv[2] === '-version' ? 0 : 1);\n`);
    await chmod(broken, 0o755);
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: broken });
    await siteHas(source);

    const done = await download({ segments: [{ start: 1, end: 2 }] });

    expect(done).toMatchObject({ status: 'failed', filePath: null, error: { code: 'clip_failed' } });
    expect(await readdir(outputDir)).toEqual([]);
  });
});

describe('a clip in the queue and the history', () => {
  const read = async (path: string) => (await getJson(service, path)).body as any;

  it('cuts the same segment when a failed one is retried', async () => {
    await ytDlp.respond({
      stdout: JSON.stringify({ title: 'Clip', duration: 10 }),
      download: { stderr: 'ERROR: unable to write data\n', exitCode: 1 },
    });
    const failed = await download({ segments: [{ start: 2, end: 4 }] });
    expect(failed.status).toBe('failed');
    await siteHas(source);

    await postTo(service, `/api/downloads/${failed.id}/retry`);

    const done = await vi.waitFor(async () => {
      const { download } = await read(`/api/downloads/${failed.id}`);
      expect(download.status).toBe('completed');
      return download as Download;
    }, 60_000);
    expect(done.segments).toEqual([{ start: 2, end: 4 }]);
    expect((await probe(done.filePath!)).duration).toBeCloseTo(2, 1);
    expect((await read('/api/history')).history).toMatchObject([{ title: 'Clip', filePath: done.filePath }]);
  });
});

describe('fast mode', () => {
  /** 20 seconds with a keyframe every 4: at 0, 4, 8, 12 and 16. */
  let keyed: string;
  beforeAll(async () => {
    keyed = await makeClip(path.join(clips, 'keyed.mp4'), {
      seconds: 20,
      video: ['-c:v', 'libx264', '-g', '100', '-keyint_min', '100', '-sc_threshold', '0', '-pix_fmt', 'yuv420p'],
    });
  });

  const fast = async (start: number, end: number, file = keyed) => {
    await siteHas(file, 20);
    const done = await download({ segments: [{ start, end }], cutMode: 'fast' });
    expect(done).toMatchObject({ status: 'completed', cutMode: 'fast' });
    return done.filePath!;
  };

  it('copies the encoded frames of the source instead of re-encoding them', async () => {
    const source = new Set(await videoPacketHashes(keyed));

    const copied = await videoPacketHashes(await fast(8, 11));

    expect(copied.length).toBeGreaterThanOrEqual(75);
    expect(copied.filter((hash) => !source.has(hash))).toEqual([]);
  });

  // With -c copy a video can only begin on a keyframe, so the start falls back to the one before.
  it.each([
    ['just before the next keyframe: almost 4 seconds early', 7.5, 11, 7],
    ['between two keyframes', 6, 11, 7],
    ['on a keyframe: where asked', 8, 11, 3],
    ['just after a keyframe: almost where asked', 4.2, 7, 3],
  ])('starts at the keyframe before the asked start, %s', async (_where, start, end, seconds) => {
    const { duration, streams } = await probe(await fast(start, end));

    expect(duration).toBeGreaterThan(seconds - 0.05);
    // The end can run over by a few frames that others depend on.
    expect(duration).toBeLessThan(seconds + 0.25);
    const frames = Number(streams.find((s) => s.codec_type === 'video')!.nb_read_frames);
    expect(frames).toBeGreaterThanOrEqual(seconds * 25);
    expect(frames).toBeLessThanOrEqual(seconds * 25 + 5);
  });

  it('keeps the codec of the source, whatever it is', async () => {
    const vp9 = await makeClip(path.join(clips, 'fast-vp9.mp4'), { seconds: 3, video: ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p'] });

    const { streams } = await probe(await fast(0, 2, vp9));

    expect(streams.map((s) => s.codec_name)).toEqual(['vp9', 'aac']);
  });
});

describe('the cut mode', () => {
  it('is precise unless fast is asked for', async () => {
    await siteHas(source);

    const done = await download({ segments: [{ start: 2, end: 3 }] });

    expect(done.cutMode).toBe('precise');
    // The source has one keyframe, at 0: only a re-encode can give just the asked second.
    expect((await probe(done.filePath!)).duration).toBeCloseTo(1, 1);
  });

  it('is refused at once when it is neither', async () => {
    const before = (await ytDlp.calls()).length;

    const response = await post({ segments: [{ start: 1, end: 2 }], cutMode: 'quick' });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'invalid_cut_mode' } });
    expect(await ytDlp.calls()).toHaveLength(before);
  });
});

describe('leaving the sound out', () => {
  const kinds = async (file: string) => (await probe(file)).streams.map(({ codec_type }) => codec_type);

  it.each([
    ['the whole video', {}, 10],
    ['a precise cut', { segments: [{ start: 1, end: 3 }] }, 2],
    ['a fast cut', { segments: [{ start: 0, end: 3 }], cutMode: 'fast' }, 3],
    ['joined parts', { segments: [{ start: 1, end: 2 }, { start: 5, end: 7 }] }, 3],
  ])('%s has a picture only', async (_, wanted, seconds) => {
    await siteHas(source);

    const done = await download({ sound: false, ...wanted });

    expect(done).toMatchObject({ status: 'completed', sound: false, filePath: path.join(outputDir, 'Clip.mp4') });
    expect(await kinds(done.filePath!)).toEqual(['video']);
    expect((await probe(done.filePath!)).duration).toBeCloseTo(seconds, 0);
    expect(await readdir(outputDir)).toEqual(['Clip.mp4']);
    // Nor is it fetched when the site has it apart.
    expect((await ytDlp.calls()).at(-1)).toContain('bv*/b');
  });

  it('keeps it unless asked, and refuses what is neither', async () => {
    await siteHas(source);
    const done = await download({});
    expect(done.sound).toBe(true);
    expect((await kinds(done.filePath!)).sort()).toEqual(['audio', 'video']);
    expect((await post({ sound: 'no' })).status).toBe(400);
  });
});

import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import type { DownloadScenario } from '../support/fakeYtDlp.ts';
import { makeClip, probe, videoPacketHashes } from '../support/clips.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { download as downloadFrom, readDownload, startDownload } from '../support/serviceClient.ts';

const vp9 = ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p'];

let ytDlp: FakeYtDlp;
let service: RunningService;
let clips: string;
let source: string;
let outputDir: string;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  clips = await mkdtemp(path.join(tmpdir(), 'anymedia-clips-'));
  source = await makeClip(path.join(clips, 'vp9.mp4'), { seconds: 2, size: '320x240', video: [...vp9, '-g', '25'] });
});
afterAll(async () => {
  await ytDlp.remove();
  await rm(clips, { recursive: true, force: true });
});
beforeEach(async () => {
  outputDir = await mkdtemp(path.join(tmpdir(), 'anymedia-playable-'));
  service = await startService({ ytDlpPath: ytDlp.path, outputDir });
});
afterEach(async () => {
  await service.close();
  await rm(outputDir, { recursive: true, force: true });
});

const siteHas = (file: string, download: DownloadScenario = {}) =>
  ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 2 }), download: { copies: { 'Clip.mp4': file }, ...download } });
const url = 'https://videos.test/watch';
const download = (body: object = {}) => downloadFrom(service, { url, ...body }, 20_000);

async function streamsOf(file: string) {
  const { streams, duration } = await probe(file);
  return { duration, video: streams.find((s) => s.codec_type === 'video')!, audio: streams.find((s) => s.codec_type === 'audio') };
}

describe('a video in a format QuickTime cannot play', () => {
  it('is saved as H.264, whole and at the same size', async () => {
    await siteHas(source);

    const done = await download();

    expect(done).toMatchObject({ status: 'completed', progress: 100 });
    expect(await readdir(outputDir)).toEqual(['Clip.mp4']);
    const { video, audio, duration } = await streamsOf(done.filePath!);
    expect(video).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', width: 320, height: 240, nb_read_frames: '50' });
    expect(audio).toMatchObject({ codec_name: 'aac' });
    expect(duration).toBeCloseTo(2, 1);
  });

  it('is still converted when the Mac cannot help with it', async () => {
    await service.close();
    const plain = path.join(clips, 'plain-ffmpeg');
    await writeFile(plain, '#!/bin/sh\ncase "$*" in *videotoolbox*) exit 1;; esac\nexec ffmpeg "$@"\n');
    await chmod(plain, 0o755);
    service = await startService({ ytDlpPath: ytDlp.path, outputDir, ffmpegPath: plain });
    await siteHas(source);

    const done = await download();

    expect(done.status).toBe('completed');
    expect((await streamsOf(done.filePath!)).video.codec_name).toBe('h264');
  });

  it('keeps more than 8 bits, as HEVC', async () => {
    const deep = [...vp9.slice(0, -1), 'yuv420p10le'];
    await siteHas(await makeClip(path.join(clips, 'deep.mp4'), { seconds: 1, size: '320x240', video: deep }));

    const { video } = await streamsOf((await download()).filePath!);

    expect(video).toMatchObject({ codec_name: 'hevc', codec_tag_string: 'hvc1' });
    expect(video.pix_fmt).toContain('10le');
  });

  it('stays without sound when none is wanted', async () => {
    await siteHas(source);

    const { video, audio } = await streamsOf((await download({ sound: false })).filePath!);

    expect(video.codec_name).toBe('h264');
    expect(audio).toBeUndefined();
  });

  it('gives converting the second half of the progress', async () => {
    await siteHas(source, { vcodec: 'vp09.00.40.08', progress: [['18', 1000, 1000]], hold: true });
    const { id } = await startDownload(service, { url });

    await vi.waitFor(async () => expect(await readDownload(service, id)).toMatchObject({ stage: 'downloading', progress: 50 }), 20_000);
    await ytDlp.release();
  });
});

describe('sound QuickTime cannot play', () => {
  it('becomes AAC, leaving the picture as it is', async () => {
    const file = path.join(clips, 'opus.mp4');
    await makeClip(file, { seconds: 1, video: ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'libopus'] });
    await siteHas(file);

    const done = await download();

    expect((await streamsOf(done.filePath!)).audio).toMatchObject({ codec_name: 'aac' });
    expect(await videoPacketHashes(done.filePath!)).toEqual(await videoPacketHashes(file));
  });
});

describe('a video QuickTime can play', () => {
  it('is saved as it came', async () => {
    const file = await makeClip(path.join(clips, 'h264.mp4'), { seconds: 1 });
    await siteHas(file);

    expect(await videoPacketHashes((await download()).filePath!)).toEqual(await videoPacketHashes(file));
  });

  it('only gets the label QuickTime knows when it is HEVC with another', async () => {
    const file = await makeClip(path.join(clips, 'hev1.mp4'), { seconds: 1, video: ['-c:v', 'libx265', '-tag:v', 'hev1', '-pix_fmt', 'yuv420p'] });
    await siteHas(file);

    const done = await download();

    expect((await streamsOf(done.filePath!)).video).toMatchObject({ codec_name: 'hevc', codec_tag_string: 'hvc1' });
  });
});

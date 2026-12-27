import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { CutMode, Segment } from '../shared/clip.ts';
import { runProcess, type RunOptions } from './childProcess.ts';
import { ServiceError } from './errors.ts';

function clipFailed(reason: unknown): ServiceError {
  console.error(reason);
  return new ServiceError('clip_failed');
}

/** Runs ffmpeg for a job, so that cancelling the job ends it. */
function runFfmpeg(ffmpegPath: string, args: string[], options: RunOptions & { signal: AbortSignal }) {
  return runProcess(ffmpegPath, args, options).catch((error: unknown) => {
    throw options.signal.aborted ? error : clipFailed(error);
  });
}

/** What ffmpeg says about a file. */
async function describe(ffmpegPath: string, input: string, signal: AbortSignal): Promise<string> {
  // ffmpeg exits with an error when given nothing to write, but has described the file by then.
  return (await runFfmpeg(ffmpegPath, ['-hide_banner', '-i', input], { signal })).stderr;
}

/** Hands on ffmpeg's `-progress` reports for a file of `length` seconds, as 0–1. */
function progressReader(length: number, onProgress: (fraction: number) => void): RunOptions['readStdout'] {
  return (stdout) =>
    void createInterface({ input: stdout }).on('line', (line) => {
      const written = line.match(/^out_time_us=(\d+)/);
      if (written && length > 0) onProgress(Math.min(Number(written[1]) / 1e6 / length, 1));
    });
}

/** In seconds, or null when ffmpeg does not know. */
function lengthIn(description: string): number | null {
  const time = description.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return time && Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
}

/** The site's length can be missing or rounded, so the file has the last word. */
function assertInside({ start, end }: Segment, description: string): void {
  const length = lengthIn(description);
  if (length === null) return;
  // Up to a second over is a rounded-up length: the cut simply stops at the end.
  if (start >= length || end > length + 1) throw new ServiceError('invalid_segment', '超出影片長度。');
}

const isDeep = (description: string) => /Video: .*(yuv\w*p1[0246]|p01[06])/.test(description);

/**
 * Settings that look like the source and play in QuickTime. More than 8 bits (HDR) would be
 * flattened by H.264 here, since QuickTime cannot play its 10-bit profile, so that becomes HEVC.
 */
function videoArgs(description: string): string[] {
  // Visually lossless.
  const codec = isDeep(description)
    ? ['-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p10le']
    : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
  return [...codec, '-preset', 'medium', '-crf', '18', ...evenSides];
}

// 4:2:0 needs even sides: an odd one gets a pixel of padding rather than a rescale.
const evenSides = ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'];

/** The same with the Mac's own video chip: many times faster, but not there on every computer. */
function chipVideoArgs(description: string): string[] {
  const codec = isDeep(description)
    ? ['-c:v', 'hevc_videotoolbox', '-profile:v', 'main10', '-tag:v', 'hvc1', '-pix_fmt', 'p010le']
    : ['-c:v', 'h264_videotoolbox', '-pix_fmt', 'yuv420p'];
  return [...codec, '-q:v', '65', ...evenSides];
}

const encoders = { chip: chipVideoArgs, software: videoArgs };
export type Encoder = keyof typeof encoders;

const aacArgs = ['-c:a', 'aac', '-b:a', '256k'];

// A copy can only begin on a keyframe. Without make_zero the lead-in would be hidden by an edit
// list, which players treat differently; with it the file plainly starts at that keyframe.
const copyArgs = ['-c', 'copy', '-avoid_negative_ts', 'make_zero'];

export interface Cut {
  input: string;
  output: string;
  segment: Segment;
  mode: CutMode;
  /** What re-encodes in precise mode. Parts to be joined must all have the same. */
  encoder: Encoder;
  sound: boolean;
  /** Aborting kills ffmpeg. */
  signal: AbortSignal;
  /** How much of the segment has been written, 0–1. */
  onProgress: (fraction: number) => void;
}

/**
 * Writes one segment of `input` as its own MP4. Precise mode starts and ends at exactly the asked
 * times; fast mode keeps the encoded streams, so it can be off by some seconds.
 */
export async function cutSegment(ffmpegPath: string, { input, output, segment, mode, encoder, sound, signal, onProgress }: Cut): Promise<void> {
  const description = await describe(ffmpegPath, input, signal);
  assertInside(segment, description);
  const args = [
    ...['-nostdin', '-v', 'error', '-progress', 'pipe:1'],
    // Before -i: ffmpeg skips to the keyframe, then (when re-encoding) decodes and drops frames up to the asked one.
    ...['-ss', String(segment.start), '-i', input, '-t', String(segment.end - segment.start)],
    ...['-map', '0:v:0', ...(sound ? ['-map', '0:a:0?'] : [])],
    ...(mode === 'fast' ? copyArgs : [...encoders[encoder](description), ...(sound ? aacArgs : [])]),
    ...['-movflags', '+faststart', output],
  ];
  const readStdout = progressReader(segment.end - segment.start, onProgress);
  const { code, stderr } = await runFfmpeg(ffmpegPath, args, { signal, readStdout });
  if (code !== 0) throw clipFailed(stderr);
}

/** Writes the picture alone, copied as it is. */
export async function dropSound(ffmpegPath: string, { input, output, signal }: Pick<Cut, 'input' | 'output' | 'signal'>): Promise<void> {
  const args = ['-nostdin', '-v', 'error', '-i', input, '-map', '0:v:0', '-c', 'copy', '-movflags', '+faststart', output];
  const { code, stderr } = await runFfmpeg(ffmpegPath, args, { signal });
  if (code !== 0) throw clipFailed(stderr);
}

export interface Join {
  /** Files with the same streams, in the order to play them, all in one folder. */
  parts: string[];
  output: string;
  /** Aborting kills ffmpeg. */
  signal: AbortSignal;
}

/** Writes the parts one after another into one MP4, copying them as they are. */
export async function joinClips(ffmpegPath: string, { parts, output, signal }: Join): Promise<void> {
  // Named relative to the list, so no folder or title has to be quoted.
  const list = path.join(path.dirname(parts[0]!), 'parts.txt');
  await writeFile(list, parts.map((part) => `file '${path.basename(part)}'\n`).join(''));
  const args = ['-nostdin', '-v', 'error', '-f', 'concat', '-i', list, '-c', 'copy', '-movflags', '+faststart', output];
  const { code, stderr } = await runFfmpeg(ffmpegPath, args, { signal });
  if (code !== 0) throw clipFailed(stderr);
}

/** Whether QuickTime needs a picture in this codec re-encoded. Sites write "vp09.00.40.08", ffmpeg "vp9". */
export const mustConvert = (codec: string) => /^(vp0?[89]|av0?1)\b/i.test(codec);

export type Conversion = Pick<Cut, 'input' | 'output' | 'signal' | 'onProgress'>;

/**
 * Writes `input` as an MP4 that QuickTime plays, re-encoding only what it cannot. Returns false,
 * having written nothing of use, when the file is fine already or cannot be converted.
 */
export async function makePlayable(ffmpegPath: string, { input, output, signal, onProgress }: Conversion): Promise<boolean> {
  const description = await describe(ffmpegPath, input, signal);
  const picture = mustConvert(description.match(/Video: (\w+)/)?.[1] ?? '');
  const sound = /Audio: (opus|vorbis|flac)\b/.test(description);
  // QuickTime plays HEVC only under this label.
  const label = /Video: hevc.*\(hev1 /.test(description);
  if (!picture && !sound && !label) return false;

  const pictures = picture ? [encoders.chip(description), encoders.software(description)] : [['-c:v', 'copy', ...(label ? ['-tag:v', 'hvc1'] : [])]];
  for (const pictureArgs of pictures) {
    const args = [
      ...['-nostdin', '-v', 'error', '-progress', 'pipe:1', '-y', '-i', input, '-map', '0:v:0', '-map', '0:a:0?'],
      ...pictureArgs,
      ...(sound ? aacArgs : ['-c:a', 'copy']),
      ...['-movflags', '+faststart', output],
    ];
    const { code, stderr } = await runFfmpeg(ffmpegPath, args, { signal, readStdout: progressReader(lengthIn(description) ?? 0, onProgress) });
    if (code === 0) return true;
    console.error(stderr);
  }
  return false;
}

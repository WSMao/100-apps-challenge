import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { Segment } from '../shared/clip.ts';
import { ServiceError } from './errors.ts';

const run = promisify(execFile);

/** What ffmpeg prints about a file. It exits with an error when given nothing to write. */
async function describeFile(ffmpegPath: string, file: string, signal: AbortSignal): Promise<string> {
  try {
    return (await run(ffmpegPath, ['-hide_banner', '-i', file], { signal, killSignal: 'SIGKILL' })).stderr;
  } catch (error) {
    return (error as { stderr?: string }).stderr ?? '';
  }
}

/** The site's length can be missing or rounded, so the file has the last word. */
function assertInside({ start, end }: Segment, description: string): void {
  const time = description.match(/Duration: (\d+):(\d+):([\d.]+)/);
  if (!time) return;
  const length = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]);
  // Up to a second over is a rounded-up length: the cut simply stops at the end.
  if (start >= length || end > length + 1) throw new ServiceError('invalid_segment', '超出影片長度。');
}

/**
 * Settings that look like the source and play in QuickTime. More than 8 bits (HDR) would be
 * flattened by H.264 here, since QuickTime cannot play its 10-bit profile, so that becomes HEVC.
 */
function videoArgs(description: string): string[] {
  const deep = /Video: .*(yuv\w*p1[0246]|p01[06])/.test(description);
  // Visually lossless.
  const codec = deep
    ? ['-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p10le']
    : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
  // 4:2:0 needs even sides: an odd one gets a pixel of padding rather than a rescale.
  return [...codec, '-preset', 'medium', '-crf', '18', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'];
}

export interface Cut {
  input: string;
  output: string;
  segment: Segment;
  /** Aborting kills ffmpeg. */
  signal: AbortSignal;
  /** How much of the segment has been written, 0–1. */
  onProgress: (fraction: number) => void;
}

/** Writes one segment of `input` as its own MP4, starting and ending at exactly the asked times. */
export async function cutSegment(ffmpegPath: string, { input, output, segment, signal, onProgress }: Cut): Promise<void> {
  const description = await describeFile(ffmpegPath, input, signal);
  assertInside(segment, description);
  signal.throwIfAborted();
  const args = [
    ...['-nostdin', '-v', 'error', '-progress', 'pipe:1'],
    // Before -i: ffmpeg skips to the keyframe, then decodes and drops frames up to the asked one.
    ...['-ss', String(segment.start), '-i', input, '-t', String(segment.end - segment.start)],
    ...['-map', '0:v:0', '-map', '0:a:0?'],
    ...videoArgs(description),
    ...['-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', output],
  ];
  const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL' });
  const length = segment.end - segment.start;
  createInterface({ input: child.stdout }).on('line', (line) => {
    const written = line.match(/^out_time_us=(\d+)/);
    if (written) onProgress(Math.min(Number(written[1]) / 1e6 / length, 1));
  });
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr = (stderr + chunk).slice(-64 * 1024)));
  await new Promise<void>((resolve, reject) => {
    const fail = (reason: unknown) => {
      console.error(reason);
      reject(new ServiceError('clip_failed'));
    };
    // An abort also raises 'error', but 'close' follows once the process is really gone.
    child.on('error', (error) => signal.aborted || fail(error));
    child.on('close', (code) => (code === 0 ? resolve() : fail(stderr)));
  });
}

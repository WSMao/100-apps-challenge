import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Writes a moving test picture with a tone, made by ffmpeg, to `file`. */
export async function makeClip(
  file: string,
  { seconds = 10, size = '160x120', video = ['-c:v', 'libx264', '-g', '250', '-pix_fmt', 'yuv420p'], audio = true } = {},
): Promise<string> {
  await run('ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', `testsrc=duration=${seconds}:size=${size}:rate=25`],
    ...(audio ? ['-f', 'lavfi', '-i', `sine=duration=${seconds}`, '-c:a', 'aac'] : []),
    ...video,
    file,
  ]);
  return file;
}

export interface Probed {
  duration: number;
  streams: { codec_type: string; codec_name: string; codec_tag_string: string; pix_fmt?: string; width?: number; height?: number; nb_read_frames?: string }[];
}

/** What ffprobe finds in a file, counting the video frames that really decode. */
export async function probe(file: string): Promise<Probed> {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file],
  ]);
  const { streams, format } = JSON.parse(stdout);
  return { streams, duration: Number(format.duration) };
}

/** A clip whose picture is one plain colour after another, so a cut shows where it came from. */
export async function makeColourClip(
  file: string,
  parts: [colour: string, seconds: number][],
  // Frames between keyframes.
  { keyframes = 250 } = {},
): Promise<string> {
  const total = parts.reduce((sum, [, seconds]) => sum + seconds, 0);
  await run('ffmpeg', [
    ...['-v', 'error'],
    ...parts.flatMap(([colour, seconds]) => ['-f', 'lavfi', '-i', `color=${colour}:duration=${seconds}:size=160x120:rate=25`]),
    ...['-f', 'lavfi', '-i', `sine=duration=${total}`],
    ...['-filter_complex', `${parts.map((_, i) => `[${i}:v]`).join('')}concat=n=${parts.length}[v]`],
    ...['-map', '[v]', '-map', `${parts.length}:a`, '-c:v', 'libx264', '-g', String(keyframes), '-pix_fmt', 'yuv420p', '-c:a', 'aac', file],
  ]);
  return file;
}

/** Which of red, green or blue the picture is at this time. */
export async function colourAt(file: string, seconds: number): Promise<string> {
  const { stdout } = await run(
    'ffmpeg',
    ['-v', 'error', '-ss', String(seconds), '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { encoding: 'buffer' },
  );
  const rgb = [...stdout];
  return ['red', 'green', 'blue'][rgb.indexOf(Math.max(...rgb))]!;
}

/** A digest of every encoded video frame stored in a file: copied frames keep theirs, re-encoded ones do not. */
export async function videoPacketHashes(file: string): Promise<string[]> {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_data_hash', 'md5'],
    ...['-show_entries', 'packet=data_hash', '-of', 'csv=p=0', file],
  ]);
  return stdout.match(/MD5:\w+/g) ?? [];
}

/** The digests of the frames between keyframes. Joining files may rewrite a keyframe's header, never these. */
export async function betweenKeyframeHashes(file: string): Promise<string[]> {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_data_hash', 'md5'],
    ...['-show_entries', 'packet=flags,data_hash', '-of', 'csv=p=0', file],
  ]);
  return stdout.split('\n').filter((line) => line.startsWith('_')).map((line) => line.match(/MD5:\w+/)![0]);
}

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

/** A digest of every encoded video frame stored in a file: copied frames keep theirs, re-encoded ones do not. */
export async function videoPacketHashes(file: string): Promise<string[]> {
  const { stdout } = await run('ffprobe', [
    ...['-v', 'error', '-select_streams', 'v:0', '-show_packets', '-show_data_hash', 'md5'],
    ...['-show_entries', 'packet=data_hash', '-of', 'csv=p=0', file],
  ]);
  return stdout.match(/MD5:\w+/g) ?? [];
}

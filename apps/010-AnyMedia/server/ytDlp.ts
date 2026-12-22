import { execFile, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { ErrorCode } from '../shared/api.ts';
import { ServiceError } from './errors.ts';

const run = promisify(execFile);

/** The part of `yt-dlp --dump-single-json` output the service reads. */
export interface YtDlpDump {
  _type?: string;
  extractor_key?: string;
  id?: string;
  playable_in_embed?: boolean;
  is_live?: boolean;
  title?: string;
  thumbnail?: string;
  duration?: number;
  formats?: { url?: string; protocol?: string; ext?: string; acodec?: string; vcodec?: string; height?: number | null; has_drm?: boolean | string; http_headers?: Record<string, string> }[];
}

// yt-dlp only reports why it failed as text. Order matters: an "Unsupported URL" line repeats
// the address, which may itself contain any of the words below.
const reasons: [RegExp, ErrorCode][] = [
  [/ERROR: Unsupported URL|is not a valid URL/i, 'unsupported_url'],
  [/DRM protect/i, 'drm_protected'],
  [/sign in|log ?in required|private video|members.only|registered users|--cookies/i, 'login_required'],
  [/unavailable|not available|has been removed|HTTP Error (404|410)/i, 'unavailable'],
];

function failureFrom(error: unknown, otherwise: ErrorCode = 'extraction_failed'): ServiceError {
  const { code, killed, stderr = '' } = error as { code?: string; killed?: boolean; stderr?: string };
  if (code === 'ENOENT') return new ServiceError('tool_missing');
  if (killed) return new ServiceError('timeout');
  const errorLines = stderr.split('\n').filter((line) => line.startsWith('ERROR')).join('\n');
  const reason = reasons.find(([pattern]) => pattern.test(errorLines));
  return new ServiceError(reason?.[1] ?? otherwise);
}

export interface YtDlpSettings {
  ytDlpPath: string;
  lookupTimeoutMs: number;
}

// --ignore-config: the user's own yt-dlp options must not change what the service gets back.
// --flat-playlist: a list page is recognised at once instead of resolving every entry.
const lookupArgs = ['--dump-single-json', '--no-playlist', '--flat-playlist', '--no-warnings', '--ignore-config'];

export async function dumpVideo(
  { ytDlpPath, lookupTimeoutMs }: YtDlpSettings,
  url: string,
  signal?: AbortSignal,
): Promise<YtDlpDump> {
  try {
    const { stdout } = await run(ytDlpPath, [...lookupArgs, '--', url], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: lookupTimeoutMs,
      killSignal: 'SIGKILL',
      signal,
    });
    return JSON.parse(stdout) as YtDlpDump;
  } catch (error) {
    throw failureFrom(error);
  }
}

// Ask for MP4, whatever the site serves: merge separate video and audio into one, or remux.
const downloadArgs = [
  '--no-playlist', '--no-warnings', '--ignore-config',
  '--format-sort', 'res,fps,vcodec:h264,acodec:aac',
  '--merge-output-format', 'mp4', '--remux-video', 'mp4',
  '--output', '%(title).150B.%(ext)s',
  // Machine-readable reports on stdout: which streams will be fetched, then each one's bytes.
  '--print', 'before_dl:anymedia-formats %(format_id)s',
  '--progress', '--newline',
  '--progress-template',
  'download:anymedia-progress %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s',
];

/** Turns yt-dlp's report lines into a 0–1 fraction of the whole download. */
function progressReader(onProgress: (fraction: number) => void) {
  let streams: string[] = [];
  return (line: string) => {
    const [kind, id = '', done, total, estimate] = line.split(' ');
    if (kind === 'anymedia-formats') streams = id.split('+');
    if (kind !== 'anymedia-progress') return;
    const size = Number(total) || Number(estimate);
    const stream = streams.indexOf(id);
    if (size > 0 && stream >= 0) onProgress((stream + Math.min(Number(done) / size, 1) || 0) / streams.length);
  };
}

export interface DownloadRequest {
  url: string;
  /** Tallest frame to accept. Null means no limit. */
  height: number | null;
  folder: string;
  onProgress: (fraction: number) => void;
  /** Aborting kills yt-dlp. */
  signal: AbortSignal;
  /** `ffmpeg` means "whichever is on PATH", which yt-dlp finds by itself. */
  ffmpegPath: string;
}

export async function downloadVideo({ ytDlpPath }: YtDlpSettings, { url, height, folder, onProgress, signal, ffmpegPath }: DownloadRequest): Promise<void> {
  const limit = height === null ? '' : `[height<=${height}]`;
  const ffmpeg = ffmpegPath === 'ffmpeg' ? [] : ['--ffmpeg-location', ffmpegPath];
  const args = [...downloadArgs, ...ffmpeg, '--format', `bv*${limit}+ba/b${limit}`, '--paths', folder, '--', url];
  const child = spawn(ytDlpPath, args, { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL' });
  createInterface({ input: child.stdout }).on('line', progressReader(onProgress));
  let stderr = '';
  // Only the end matters: that is where the reason is.
  child.stderr.setEncoding('utf8').on('data', (chunk) => (stderr = (stderr + chunk).slice(-64 * 1024)));
  await new Promise<void>((resolve, reject) => {
    // An abort also raises 'error', but 'close' follows once the process is really gone.
    child.on('error', (error) => signal.aborted || reject(failureFrom(error, 'download_failed')));
    child.on('close', (code) => (code === 0 ? resolve() : reject(failureFrom({ stderr }, 'download_failed'))));
  });
}

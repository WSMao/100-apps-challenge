import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import type { ErrorCode } from '../shared/api.ts';
import type { TitleLanguage } from '../shared/titleLanguage.ts';
import { runProcess } from './childProcess.ts';
import { ServiceError } from './errors.ts';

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
  fps?: number | null;
  /** From the plugin for Threads, where one post can have several. */
  videos_in_post?: number;
  formats?: { url?: string; protocol?: string; ext?: string; acodec?: string; vcodec?: string; width?: number | null; height?: number | null; has_drm?: boolean | string; fps?: number | null; rows?: number; columns?: number; fragments?: { url?: string; duration?: number }[]; http_headers?: Record<string, string> }[];
}

// yt-dlp only reports why it failed as text. Order matters: an "Unsupported URL" line repeats
// the address, which may itself contain any of the words below.
const reasons: [RegExp, ErrorCode, message?: string][] = [
  [/ERROR: Unsupported URL|is not a valid URL/i, 'unsupported_url'],
  [/There is no video in this post/, 'unsupported_url', '這篇貼文沒有影片。'],
  [/DRM protect/i, 'drm_protected'],
  [/sign in|log ?in required|private video|members.only|registered users|--cookies/i, 'login_required'],
  [/unavailable|not available|has been removed|HTTP Error (404|410)/i, 'unavailable'],
];

function failureFrom(error: unknown, otherwise: ErrorCode = 'extraction_failed'): ServiceError {
  const { code, stderr = '' } = error as { code?: string; stderr?: string };
  if (code === 'ENOENT') return new ServiceError('tool_missing');
  const errorLines = stderr.split('\n').filter((line) => line.startsWith('ERROR')).join('\n');
  const reason = reasons.find(([pattern]) => pattern.test(errorLines));
  return new ServiceError(reason?.[1] ?? otherwise, reason?.[2]);
}

export interface YtDlpSettings {
  ytDlpPath: string;
  lookupTimeoutMs: number;
}

/** Sites that yt-dlp cannot read by itself. */
const pluginArgs = ['--plugin-dirs', path.join(import.meta.dirname, 'plugins')];

// --ignore-config: the user's own yt-dlp options must not change what the service gets back.
// --flat-playlist: a list page is recognised at once instead of resolving every entry.
const lookupArgs = [...pluginArgs, '--dump-single-json', '--no-playlist', '--flat-playlist', '--no-warnings', '--ignore-config'];

/** yt-dlp asks for English by itself, and sites that translate titles then do. */
function languageArgs(titleLanguage: TitleLanguage): string[] {
  const [base] = titleLanguage.split('-');
  const wanted = base === titleLanguage ? titleLanguage : `${titleLanguage},${base};q=0.9`;
  return ['--add-headers', `Accept-Language:${wanted}${base === 'en' ? '' : ',en;q=0.5'}`];
}

const maxDumpLength = 64 * 1024 * 1024;

export async function dumpVideo(
  { ytDlpPath, lookupTimeoutMs }: YtDlpSettings,
  url: string,
  titleLanguage: TitleLanguage,
  signal?: AbortSignal,
): Promise<YtDlpDump> {
  const deadline = AbortSignal.timeout(lookupTimeoutMs);
  let stdout = '';
  try {
    const { code, stderr } = await runProcess(ytDlpPath, [...lookupArgs, ...languageArgs(titleLanguage), '--', url], {
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      // Past the limit the rest is dropped, and what is left no longer parses.
      readStdout: (stream) =>
        void stream.setEncoding('utf8').on('data', (chunk) => stdout.length <= maxDumpLength && (stdout += chunk)),
    });
    if (code !== 0) throw { stderr };
    return JSON.parse(stdout) as YtDlpDump;
  } catch (error) {
    throw deadline.aborted ? new ServiceError('timeout') : failureFrom(error);
  }
}

// Ask for MP4, whatever the site serves: merge separate video and audio into one, or remux.
const downloadArgs = [
  ...pluginArgs,
  '--no-playlist', '--no-warnings', '--ignore-config',
  '--merge-output-format', 'mp4', '--remux-video', 'mp4',
  // HLS and DASH come in many small pieces. More at once invites sites to throttle or refuse.
  '--concurrent-fragments', '4',
  '--output', '%(title).150B.%(ext)s',
  // Machine-readable reports on stdout: which streams will be fetched and the picture's codec, then each one's bytes.
  '--print', 'before_dl:anymedia-formats %(format_id)s %(vcodec)s',
  '--progress', '--newline',
  '--progress-template',
  'download:anymedia-progress %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(progress.speed)s',
];

/** Told how much of the whole download is done, 0–1, and how fast it goes when yt-dlp knows. */
export type OnDownloadProgress = (fraction: number, bytesPerSecond: number | null) => void;

/** Reads yt-dlp's report lines. */
function progressReader(onProgress: OnDownloadProgress, onCodec: (codec: string) => void) {
  let streams: string[] = [];
  return (line: string) => {
    const [kind, id = '', done, total, estimate, speed] = line.split(' ');
    if (kind === 'anymedia-formats') {
      streams = id.split('+');
      onCodec(done ?? '');
    }
    if (kind !== 'anymedia-progress') return;
    const size = Number(total) || Number(estimate);
    const stream = streams.indexOf(id);
    if (size > 0 && stream >= 0) {
      onProgress((stream + Math.min(Number(done) / size, 1) || 0) / streams.length, Number(speed) || null);
    }
  };
}

export interface DownloadRequest {
  /** The video, as looked up before. yt-dlp asks the site again by itself if this no longer works. */
  dump: YtDlpDump;
  titleLanguage: TitleLanguage;
  /** The quality to stay within, as in "1080p". Null means no limit. */
  height: number | null;
  /** Without it no separate sound is fetched, though the picture's own file may still carry some. */
  sound: boolean;
  folder: string;
  onProgress: OnDownloadProgress;
  /** Told the picture's codec before the download begins, as the site names it: "vp09.00.40.08", or "NA". */
  onCodec: (codec: string) => void;
  /** Aborting kills yt-dlp and whatever it started. */
  signal: AbortSignal;
  /** `ffmpeg` means "whichever is on PATH", which yt-dlp finds by itself. */
  ffmpegPath: string;
}

export async function downloadVideo({ ytDlpPath }: YtDlpSettings, { dump, titleLanguage, height, sound, folder, onProgress, onCodec, signal, ffmpegPath }: DownloadRequest): Promise<void> {
  // Sorted rather than filtered: yt-dlp measures the shorter side, takes the best within the limit, and still
  // has an answer when all are larger or the site does not say.
  const sort = `${height === null ? 'res' : `res:${height}`},fps,vcodec:h264,acodec:aac`;
  const ffmpeg = ffmpegPath === 'ffmpeg' ? [] : ['--ffmpeg-location', ffmpegPath];
  const details = path.join(folder, 'details.json');
  await writeFile(details, JSON.stringify(dump));
  const args = [...downloadArgs, ...languageArgs(titleLanguage), ...ffmpeg, '--format', sound ? 'bv*+ba/b' : 'bv*/b', '--format-sort', sort, '--paths', folder, '--load-info-json', details];
  const { code, stderr } = await runProcess(ytDlpPath, args, {
    signal,
    readStdout: (stdout) => void createInterface({ input: stdout }).on('line', progressReader(onProgress, onCodec)),
  }).catch((error: unknown) => {
    throw signal.aborted ? error : failureFrom(error, 'download_failed');
  });
  if (code !== 0) throw failureFrom({ stderr }, 'download_failed');
}

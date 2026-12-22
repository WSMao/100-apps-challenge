import { execFile } from 'node:child_process';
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

function failureFrom(error: unknown): ServiceError {
  const { code, killed, stderr = '' } = error as { code?: string; killed?: boolean; stderr?: string };
  if (code === 'ENOENT') return new ServiceError('tool_missing');
  if (killed) return new ServiceError('timeout');
  const errorLines = stderr.split('\n').filter((line) => line.startsWith('ERROR')).join('\n');
  const reason = reasons.find(([pattern]) => pattern.test(errorLines));
  return new ServiceError(reason?.[1] ?? 'extraction_failed');
}

export interface YtDlpSettings {
  ytDlpPath: string;
  lookupTimeoutMs: number;
}

// --ignore-config: the user's own yt-dlp options must not change what the service gets back.
// --flat-playlist: a list page is recognised at once instead of resolving every entry.
const lookupArgs = ['--dump-single-json', '--no-playlist', '--flat-playlist', '--no-warnings', '--ignore-config'];

export async function dumpVideo({ ytDlpPath, lookupTimeoutMs }: YtDlpSettings, url: string): Promise<YtDlpDump> {
  try {
    const { stdout } = await run(ytDlpPath, [...lookupArgs, '--', url], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: lookupTimeoutMs,
      killSignal: 'SIGKILL',
    });
    return JSON.parse(stdout) as YtDlpDump;
  } catch (error) {
    throw failureFrom(error);
  }
}

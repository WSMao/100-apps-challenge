import type { Preview } from '../shared/api.ts';
import type { MediaRelay } from './mediaRelay.ts';
import type { YtDlpDump } from './ytDlp.ts';

type Format = NonNullable<YtDlpDump['formats']>[number];

const previewHeight = 720;

/**
 * Whether a `<video>` can play the format by itself: one plain file with picture and sound.
 * Playlists (HLS, DASH) are left out, so the relay never follows addresses listed inside one.
 */
function isPlayableFile({ url, protocol, ext, vcodec, acodec }: Format): boolean {
  if (!url || !/^https?:/i.test(url)) return false;
  return (protocol === 'http' || protocol === 'https') && (ext === 'mp4' || ext === 'webm') && vcodec !== 'none' && acodec !== 'none';
}

/** The sharpest file up to 720p, else the smallest above it. yt-dlp lists formats worst first. */
function fileOf(formats: Format[]): Format | undefined {
  const files = formats.filter(isPlayableFile);
  const height = (f: Format) => f.height ?? 0;
  const modest = files.filter((f) => height(f) <= previewHeight);
  if (modest.length === 0) return files.sort((a, b) => height(a) - height(b))[0];
  return modest.reduce((best, f) => (height(f) >= height(best) ? f : best));
}

export function previewOf(dump: YtDlpDump, relay: MediaRelay): Preview {
  const youtubeId = dump.extractor_key === 'Youtube' && dump.playable_in_embed !== false ? (dump.id ?? null) : null;
  const file = fileOf(dump.formats ?? []);
  return { youtubeId, relayPath: file?.url ? relay.register({ url: file.url, headers: file.http_headers }) : null };
}

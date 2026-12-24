import type { Film, Preview } from '../shared/api.ts';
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

// Sharp enough for the timeline, without fetching many sheets.
const filmHeight = 90;

/** YouTube's small pictures, which yt-dlp lists as formats of their own. */
function filmOf(formats: Format[]): Film | null {
  const sizes = formats.filter((f) => f.ext === 'mhtml' && f.rows && f.columns && f.width && f.height && f.fragments?.length);
  const best = sizes.filter((f) => f.height! <= filmHeight).sort((a, b) => b.height! - a.height!)[0];
  if (!best) return null;
  const [rows, columns] = [best.rows!, best.columns!];
  const fragments = best.fragments!;
  const total = fragments.reduce((sum, { duration = 0 }) => sum + duration, 0);
  // All but the last sheet are full. With a single sheet, only the rate says how many pictures it has.
  const secondsPerPicture = fragments.length > 1 ? fragments[0]!.duration! / (rows * columns) : 1 / (best.fps || (rows * columns) / total);
  if (!(secondsPerPicture > 0) || !fragments.every(({ url, duration }) => url && /^https:/i.test(url) && duration)) return null;
  const sheets = fragments.map(({ url, duration }) => {
    const pictures = Math.min(rows * columns, Math.max(1, Math.round(duration! / secondsPerPicture)));
    return { url: url!, columns: Math.min(columns, pictures), rows: Math.ceil(pictures / columns), pictures };
  });
  return { sheets, secondsPerPicture, ratio: best.width! / best.height! };
}

export function previewOf(dump: YtDlpDump, relay: MediaRelay): Preview {
  const youtubeId = dump.extractor_key === 'Youtube' && dump.playable_in_embed !== false ? (dump.id ?? null) : null;
  const file = fileOf(dump.formats ?? []);
  return {
    youtubeId,
    relayPath: file?.url ? relay.register({ url: file.url, headers: file.http_headers }) : null,
    film: filmOf(dump.formats ?? []),
  };
}

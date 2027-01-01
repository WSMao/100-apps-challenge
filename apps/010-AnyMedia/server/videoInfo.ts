import type { Quality, VideoInfo } from '../shared/api.ts';
import type { TitleLanguage } from '../shared/titleLanguage.ts';
import { ServiceError } from './errors.ts';
import type { MediaRelay } from './mediaRelay.ts';
import { previewOf } from './preview.ts';
import { dumpVideo, type YtDlpDump, type YtDlpSettings } from './ytDlp.ts';

function qualitiesOf(formats: NonNullable<YtDlpDump['formats']>): Quality[] {
  const heights = formats.filter((f) => f.vcodec !== 'none' && f.height).map((f) => Math.min(f.height!, f.width ?? Infinity));
  return [...new Set(heights)].sort((a, b) => b - a).map((height) => ({ height }));
}

export function webAddress(input: unknown): string {
  const url = typeof input === 'string' ? URL.parse(input.trim()) : null;
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') throw new ServiceError('invalid_url');
  return url.href;
}

function assertDownloadable(dump: YtDlpDump): void {
  if (dump._type === 'playlist') {
    throw new ServiceError('unsupported_url', '不支援播放清單或列表頁面，請貼上單一影片的網址。');
  }
  if (dump.is_live) throw new ServiceError('unavailable', '直播進行中的影片無法取得，請等直播結束後再試。');
  const videoFormats = (dump.formats ?? []).filter((f) => f.vcodec !== 'none');
  if (videoFormats.length > 0 && videoFormats.every((f) => f.has_drm === true)) {
    throw new ServiceError('drm_protected');
  }
}

/** What yt-dlp says about a video, refusing what AnyMedia does not download. */
export async function inspectVideo(
  settings: YtDlpSettings,
  url: string,
  titleLanguage: TitleLanguage,
  signal?: AbortSignal,
): Promise<YtDlpDump> {
  const dump = await dumpVideo(settings, url, titleLanguage, signal);
  assertDownloadable(dump);
  return dump;
}

// Sites sign their file addresses for a limited time, often hours.
const lookupStaysFreshMs = 10 * 60_000;

/** The last video the page looked up, so that downloading it does not ask the site again. */
export function createLatestLookup() {
  let latest: { url: string; dump: YtDlpDump; at: number } | null = null;
  let known: { url: string; title: string | null } | null = null;
  return {
    keep(url: string, dump: YtDlpDump): void {
      latest = { url, dump, at: Date.now() };
      known = { url, title: dump.title || null };
    },
    /** Still known after the details have been handed out. */
    titleOf: (url: string) => (known?.url === url ? known.title : null),
    /** Handed out once: a retry, or a second download, starts from what the site says then. */
    take(url: string): YtDlpDump | null {
      if (latest?.url !== url) return null;
      const { dump, at } = latest;
      latest = null;
      return Date.now() - at < lookupStaysFreshMs ? dump : null;
    },
  };
}

export type LatestLookup = ReturnType<typeof createLatestLookup>;

interface LookupContext {
  relay: MediaRelay;
  latestLookup: LatestLookup;
  titleLanguage: TitleLanguage;
}

export async function lookUpVideo(
  settings: YtDlpSettings,
  { relay, latestLookup, titleLanguage }: LookupContext,
  input: unknown,
): Promise<VideoInfo> {
  const url = webAddress(input);
  const dump = await inspectVideo(settings, url, titleLanguage);
  latestLookup.keep(url, dump);
  return {
    url,
    title: dump.title ?? '',
    thumbnailUrl: dump.thumbnail ?? null,
    durationSeconds: dump.duration ?? null,
    fps: dump.fps ?? null,
    qualities: qualitiesOf(dump.formats ?? []),
    preview: previewOf(dump, relay),
    videosInPost: dump.videos_in_post ?? 1,
  };
}

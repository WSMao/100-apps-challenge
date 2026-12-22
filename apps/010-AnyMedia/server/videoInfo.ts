import type { Quality, VideoInfo } from '../shared/api.ts';
import { ServiceError } from './errors.ts';
import type { MediaRelay } from './mediaRelay.ts';
import { previewOf } from './preview.ts';
import { dumpVideo, type YtDlpDump, type YtDlpSettings } from './ytDlp.ts';

function qualitiesOf(formats: NonNullable<YtDlpDump['formats']>): Quality[] {
  const heights = formats.filter((f) => f.vcodec !== 'none' && f.height).map((f) => f.height as number);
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
export async function inspectVideo(settings: YtDlpSettings, url: string, signal?: AbortSignal): Promise<YtDlpDump> {
  const dump = await dumpVideo(settings, url, signal);
  assertDownloadable(dump);
  return dump;
}

export async function lookUpVideo(settings: YtDlpSettings, relay: MediaRelay, input: unknown): Promise<VideoInfo> {
  const url = webAddress(input);
  const dump = await inspectVideo(settings, url);
  return {
    url,
    title: dump.title ?? '',
    thumbnailUrl: dump.thumbnail ?? null,
    durationSeconds: dump.duration ?? null,
    qualities: qualitiesOf(dump.formats ?? []),
    preview: previewOf(dump, relay),
  };
}

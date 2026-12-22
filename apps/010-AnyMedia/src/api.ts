import type {
  Download,
  DownloadListResponse,
  DownloadResponse,
  ErrorResponse,
  HistoryEntry,
  HistoryResponse,
  OutputMode,
  Settings,
  SettingsResponse,
  VideoInfo,
  VideoInfoResponse,
} from '../shared/api.ts';
import type { CutMode, Segment } from '../shared/clip.ts';

/** Calls the local service. Rejects with the reason to show the user. */
async function call<T extends object>(path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(
      path,
      body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    throw new Error('連不到本機服務，請確認 AnyMedia 仍在執行。');
  }
  const answer = (await response.json().catch(() => null)) as T | ErrorResponse | null;
  if (answer && response.ok) return answer as T;
  throw new Error((answer as ErrorResponse | null)?.error.message ?? '本機服務發生錯誤。');
}

export async function fetchVideoInfo(url: string): Promise<VideoInfo> {
  return (await call<VideoInfoResponse>('/api/video-info', { url })).video;
}

export async function startDownload(
  url: string,
  height: number | null,
  segments: Segment[],
  cutMode: CutMode,
  output: OutputMode,
): Promise<Download> {
  return (await call<DownloadResponse>('/api/downloads', { url, height, segments, cutMode, output })).download;
}

export async function fetchDownloads(): Promise<Download[]> {
  return (await call<DownloadListResponse>('/api/downloads')).downloads;
}

export async function cancelDownload(id: string): Promise<Download> {
  return (await call<DownloadResponse>(`/api/downloads/${id}/cancel`, {})).download;
}

export async function retryDownload(id: string): Promise<Download> {
  return (await call<DownloadResponse>(`/api/downloads/${id}/retry`, {})).download;
}

export async function fetchSettings(): Promise<Settings> {
  return (await call<SettingsResponse>('/api/settings')).settings;
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  return (await call<SettingsResponse>('/api/settings', settings)).settings;
}

export async function fetchHistory(): Promise<HistoryEntry[]> {
  return (await call<HistoryResponse>('/api/history')).history;
}

import type {
  Download,
  DownloadListResponse,
  DownloadResponse,
  ErrorResponse,
  HistoryItem,
  HistoryResponse,
  NewDownload,
  Settings,
  SettingsResponse,
  ToolsStatus,
  VideoInfo,
  VideoInfoResponse,
} from '../shared/api.ts';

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

export async function startDownload(request: NewDownload): Promise<Download> {
  return (await call<DownloadResponse>('/api/downloads', request)).download;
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

/** Forgets what is over, and the history. The files stay. */
export async function clearDownloads(): Promise<void> {
  await call<DownloadListResponse>('/api/downloads/clear', {});
}

/** Takes one that is over off the list, and out of the history. The files stay. */
export async function removeDownload(id: string): Promise<void> {
  await call<DownloadResponse>(`/api/downloads/${id}/remove`, {});
}

/** Takes one from an earlier run off the list. The file stays. */
export async function removeHistoryItem(id: string): Promise<HistoryItem[]> {
  return (await call<HistoryResponse>(`/api/history/${id}/remove`, {})).history;
}

/** Opens a saved file, or shows it in Finder. */
export async function openFile(filePath: string, inFolder: boolean): Promise<void> {
  await call<object>('/api/files/open', { filePath, inFolder });
}

export async function fetchSettings(): Promise<Settings> {
  return (await call<SettingsResponse>('/api/settings')).settings;
}

export async function saveSettings(changes: Partial<Settings>): Promise<Settings> {
  return (await call<SettingsResponse>('/api/settings', changes)).settings;
}

/** Asks for a folder in the Mac's own window, and saves files there from now on. Closing it changes nothing. */
export async function pickOutputFolder(): Promise<Settings> {
  return (await call<SettingsResponse>('/api/settings/pick-folder', {})).settings;
}

export async function fetchHistory(): Promise<HistoryItem[]> {
  return (await call<HistoryResponse>('/api/history')).history;
}

export function fetchTools(): Promise<ToolsStatus> {
  return call<ToolsStatus>('/api/tools');
}

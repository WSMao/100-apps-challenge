import type { ErrorResponse, VideoInfo, VideoInfoResponse } from '../shared/api.ts';

/** Asks the local service about a video. Rejects with the reason to show the user. */
export async function fetchVideoInfo(url: string): Promise<VideoInfo> {
  let response: Response;
  try {
    response = await fetch('/api/video-info', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  } catch {
    throw new Error('連不到本機服務，請確認 AnyMedia 仍在執行。');
  }
  const body = (await response.json().catch(() => null)) as VideoInfoResponse | ErrorResponse | null;
  if (body && 'video' in body) return body.video;
  throw new Error(body?.error.message ?? '本機服務發生錯誤。');
}

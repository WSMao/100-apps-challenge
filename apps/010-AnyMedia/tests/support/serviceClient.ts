import { expect, vi } from 'vitest';
import type { RunningService } from '../../server/service.ts';
import type { Download } from '../../shared/api.ts';

/** A service in this process, or the address of one in another. */
type Target = Pick<RunningService, 'url'>;

/** Sends a body the way the interface does. */
export const post = (service: Target, path: string, body: object = {}) =>
  fetch(`${service.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const answer = async (response: Response) => ({ status: response.status, body: (await response.json()) as unknown });

export const getJson = async (service: Target, path: string) => answer(await fetch(`${service.url}${path}`));

export const postJson = async (service: Target, path: string, body: object) => answer(await post(service, path, body));

export const downloadOf = async (response: Response) => ((await response.json()) as { download: Download }).download;

export const readDownload = async (service: Target, id: string) => downloadOf(await fetch(`${service.url}/api/downloads/${id}`));

/** Asks for a download, which the service must accept. */
export async function startDownload(service: Target, body: object = {}): Promise<Download> {
  const response = await post(service, '/api/downloads', { url: 'https://www.youtube.com/watch?v=x', ...body });
  expect(response.status).toBe(202);
  return downloadOf(response);
}

/** Waits until a download has ended, one way or the other. */
export const whenEnded = (service: Target, id: string, timeoutMs = 20_000) =>
  vi.waitFor(async () => {
    const download = await readDownload(service, id);
    expect(['queued', 'downloading']).not.toContain(download.status);
    return download;
  }, timeoutMs);

/** Starts a download and waits until it has ended. */
export const download = async (service: Target, body: object = {}, timeoutMs?: number) =>
  whenEnded(service, (await startDownload(service, body)).id, timeoutMs);

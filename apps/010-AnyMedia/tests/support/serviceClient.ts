import { expect, vi } from 'vitest';
import type { RunningService } from '../../server/service.ts';
import type { Download } from '../../shared/api.ts';

const answer = async (response: Response) => ({ status: response.status, body: (await response.json()) as unknown });

export const getJson = async (service: RunningService, path: string) => answer(await fetch(`${service.url}${path}`));

export const postJson = async (service: RunningService, path: string, body: object) =>
  answer(
    await fetch(`${service.url}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

/** Starts a download and waits until it has ended, one way or the other. */
export async function download(service: RunningService, url = 'https://www.youtube.com/watch?v=x'): Promise<Download> {
  const started = await postJson(service, '/api/downloads', { url });
  expect(started.status).toBe(202);
  const { id } = (started.body as { download: Download }).download;
  return vi.waitFor(async () => {
    const { body } = await getJson(service, `/api/downloads/${id}`);
    const { download } = body as { download: Download };
    expect(['queued', 'downloading']).not.toContain(download.status);
    return download;
  }, 4000);
}

import { useEffect, useSyncExternalStore } from 'react';
import type { Download, NewDownload } from '../shared/api.ts';
import { cancelDownload, clearDownloads, fetchDownloads, removeDownload, retryDownload, startDownload } from './api.ts';

// The queue lives in the service; this keeps the page's copy of it, whichever video is shown.

interface Queue {
  /** Null until the service has answered. */
  downloads: Download[] | null;
  /** Why the queue could not be read or changed. */
  problem: string | null;
}

/** Waiting its turn, or being fetched. */
export const isActive = ({ status }: Download) => status === 'queued' || status === 'downloading';

let queue: Queue = { downloads: null, problem: null };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
let latest = 0;

function show(next: Queue): void {
  queue = next;
  for (const listener of listeners) listener();
}

async function refresh(): Promise<void> {
  clearTimeout(timer);
  const asked = ++latest;
  let next: Queue;
  try {
    next = { downloads: await fetchDownloads(), problem: null };
  } catch (error) {
    next = { ...queue, problem: (error as Error).message };
  }
  // A later question has been asked meanwhile, and its answer is the newer one.
  if (asked !== latest) return;
  show(next);
  const unfinished = next.downloads?.some(isActive);
  if (unfinished || next.problem) timer = setTimeout(refresh, 500);
}

/** Adds a download to the queue. Rejects with the reason when the service will not take it. */
export async function enqueue(request: NewDownload): Promise<void> {
  await startDownload(request);
  await refresh();
}

async function change(action: Promise<unknown>): Promise<void> {
  try {
    await action;
    await refresh();
  } catch (error) {
    show({ ...queue, problem: (error as Error).message });
  }
}

export const cancel = (id: string) => change(cancelDownload(id));
export const clear = () => change(clearDownloads());
export const remove = (id: string) => change(removeDownload(id));
export const retry = (id: string) => change(retryDownload(id));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useDownloadQueue(): Queue {
  useEffect(() => void refresh(), []);
  return useSyncExternalStore(subscribe, () => queue);
}

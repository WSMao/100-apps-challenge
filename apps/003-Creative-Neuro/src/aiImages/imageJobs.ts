/**
 * Which Images have an AI job running or just failed (spec #252, #288). UI-free.
 * Path: src/aiImages/imageJobs.ts
 *
 * Kept outside the project store on purpose: progress is not project data, so it never reaches Undo,
 * autosave or export. Regenerate (#288) and edit with AI (#289) start a job per Image (see `imageScopeKey`);
 * the Image's overlay shows it ("generating", cancel, the error) and a second job for the same Image
 * is refused while one runs.
 */
import { observableValue, useObservable } from '../utils/observableValue.ts';

export type ImageJobState = { status: 'running' } | { status: 'failed'; error: unknown };

interface JobEntry {
  state: ImageJobState;
  controller: AbortController;
}

const jobs = observableValue<ReadonlyMap<string, JobEntry>>(new Map());

function put(key: string, entry: JobEntry | null): void {
  const next = new Map(jobs.get());
  if (entry) next.set(key, entry);
  else next.delete(key);
  jobs.set(next);
}

export interface ImageJob {
  signal: AbortSignal;
  /** The job is over without an error (done or cancelled): the Image goes back to idle. */
  finish: () => void;
  /** The job failed: the Image shows `error` until it is dismissed. */
  fail: (error: unknown) => void;
}

export const getImageJob = (key: string): ImageJobState | undefined => jobs.get().get(key)?.state;

export const isImageJobRunning = (key: string): boolean => getImageJob(key)?.status === 'running';

/** Starts a job for the Image `key`, or null when one is already running. A failed one is replaced. */
export function startImageJob(key: string): ImageJob | null {
  if (isImageJobRunning(key)) return null;
  const controller = new AbortController();
  put(key, { state: { status: 'running' }, controller });
  const mine = () => jobs.get().get(key)?.controller === controller;
  return {
    signal: controller.signal,
    finish: () => mine() && put(key, null),
    fail: (error) => mine() && put(key, { state: { status: 'failed', error }, controller }),
  };
}

/** Cancels the running job of `key` (its service call is aborted; nothing is changed). */
export function cancelImageJob(key: string): void {
  const entry = jobs.get().get(key);
  if (!entry) return;
  entry.controller.abort();
  put(key, null);
}

/** Clears a failed job's message. */
export function dismissImageJob(key: string): void {
  if (getImageJob(key)?.status === 'failed') put(key, null);
}

/** React: the job state of the Image `key`. */
export function useImageJob(key: string): ImageJobState | undefined {
  return useObservable(jobs).get(key)?.state;
}

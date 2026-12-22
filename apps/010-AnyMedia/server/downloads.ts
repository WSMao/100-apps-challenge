import { randomUUID } from 'node:crypto';
import { constants, copyFile, link, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Download } from '../shared/api.ts';
import { segmentProblem, type CutMode, type Segment } from '../shared/clip.ts';
import { cutSegment } from './clip.ts';
import { ServiceError } from './errors.ts';
import type { Store } from './store.ts';
import { inspectVideo, webAddress } from './videoInfo.ts';
import { downloadVideo, type YtDlpSettings } from './ytDlp.ts';

export interface DownloadSettings extends YtDlpSettings {
  store: Store;
  ffmpegPath: string;
}

/** Puts `file` at `target`, failing with EEXIST rather than replacing what is there. */
async function place(file: string, target: string): Promise<void> {
  try {
    await link(file, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw error;
    // Some disks (exFAT) have no hard links.
    await copyFile(file, target, constants.COPYFILE_EXCL);
  }
}

/** The name of the video yt-dlp left in the staging folder. */
async function downloadedFile(staging: string): Promise<string> {
  // A real file only: a link could point anywhere on the computer.
  const entries = await readdir(staging, { withFileTypes: true });
  const name = entries.find((entry) => entry.isFile() && entry.name.endsWith('.mp4'))?.name;
  if (!name) throw new ServiceError('download_failed');
  return name;
}

/** Moves the finished file out of its staging folder into the output folder. */
async function publish(staging: string, outputDir: string): Promise<string> {
  const name = await downloadedFile(staging);
  const ext = '.mp4';
  // A title that starts with a dot would make a file Finder does not show.
  const stem = name.slice(0, -ext.length).replace(/^\.+/, '') || 'video';
  for (let copy = 1; ; copy++) {
    const target = path.join(outputDir, copy === 1 ? `${stem}${ext}` : `${stem} (${copy})${ext}`);
    try {
      await place(path.join(staging, name), target);
      return target;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

function chosenHeight(input: unknown): number | null {
  if (input === undefined || input === null) return null;
  if (!Number.isInteger(input) || (input as number) <= 0) throw new ServiceError('invalid_quality');
  return input as number;
}

/** Empty when the whole video is wanted. */
function chosenSegments(input: unknown): Segment[] {
  if (input === undefined || input === null) return [];
  // A list so that several can follow; only one is cut for now.
  if (!Array.isArray(input) || input.length > 1) throw new ServiceError('invalid_segment');
  return input.map((item: { start?: unknown; end?: unknown } | null) => {
    const segment = { start: item?.start as number, end: item?.end as number };
    const problem = segmentProblem(segment, null);
    if (problem) throw new ServiceError('invalid_segment', problem);
    return segment;
  });
}

function chosenCutMode(input: unknown): CutMode {
  if (input === undefined || input === null) return 'precise';
  if (input !== 'precise' && input !== 'fast') throw new ServiceError('invalid_cut_mode');
  return input;
}

/** Anything that is not yt-dlp's doing is the file system refusing us. */
function unexpected(error: unknown): ServiceError {
  console.error(error);
  return new ServiceError((error as NodeJS.ErrnoException).code ? 'output_unwritable' : 'download_failed');
}

export function createDownloads(settings: DownloadSettings) {
  const jobs = new Map<string, Download>();

  // One job at a time; the others wait here in the order they were asked for.
  const waiting: Download[] = [];
  let active: { job: Download; abort: AbortController; done: Promise<void> } | null = null;

  async function run(job: Download, signal: AbortSignal): Promise<void> {
    // Also refuses playlists, live streams and DRM before anything is fetched.
    const { title = '', duration = null } = await inspectVideo(settings, job.url, signal);
    job.title = title;
    signal.throwIfAborted();
    for (const segment of job.segments) {
      const problem = segmentProblem(segment, duration);
      if (problem) throw new ServiceError('invalid_segment', problem);
    }
    const outputDir = path.resolve((await settings.store.settings()).outputDir);
    await mkdir(outputDir, { recursive: true });
    // yt-dlp only ever writes here, so it cannot touch a file the user already has.
    const staging = await mkdtemp(path.join(outputDir, '.anymedia-'));
    try {
      const [segment] = job.segments;
      // 100 means saved, so the work itself stops at 99.
      const reach = (fraction: number) => (job.progress = Math.max(job.progress, Math.min(Math.floor(fraction * 100), 99)));
      // With a cut to follow, the download is the first half.
      const share = segment ? 0.5 : 1;
      await downloadVideo(settings, {
        url: job.url,
        height: job.height,
        folder: staging,
        ffmpegPath: settings.ffmpegPath,
        signal,
        onProgress: (fraction) => reach(fraction * share),
      });
      let finished = staging;
      if (segment) {
        const name = await downloadedFile(staging);
        finished = path.join(staging, 'cut');
        await mkdir(finished);
        await cutSegment(settings.ffmpegPath, {
          input: path.join(staging, name),
          output: path.join(finished, name),
          segment,
          mode: job.cutMode,
          signal,
          onProgress: (fraction) => reach(share + fraction * (1 - share)),
        });
      }
      // Past this point the file is the user's: a cancel that comes later changes nothing.
      signal.throwIfAborted();
      job.filePath = await publish(finished, outputDir);
      // The file is saved either way, so a history that cannot be written does not fail the job.
      await settings.store.record({ title: job.title, url: job.url, filePath: job.filePath }).catch(console.error);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    job.progress = 100;
    job.status = 'completed';
  }

  function next(): void {
    const job = active ? undefined : waiting.shift();
    if (!job) return;
    job.status = 'downloading';
    const abort = new AbortController();
    const done = run(job, abort.signal)
      .catch((error: unknown) => {
        if (abort.signal.aborted) {
          job.status = 'cancelled';
          return;
        }
        const failure = error instanceof ServiceError ? error : unexpected(error);
        job.status = 'failed';
        job.error = { code: failure.code, message: failure.message };
      })
      .finally(() => {
        active = null;
        next();
      });
    active = { job, abort, done };
  }

  return {
    start(input: unknown, height: unknown, segments?: unknown, cutMode?: unknown): Download {
      const job: Download = {
        id: randomUUID(),
        url: webAddress(input),
        title: null,
        height: chosenHeight(height),
        segments: chosenSegments(segments),
        cutMode: chosenCutMode(cutMode),
        status: 'queued',
        progress: 0,
        filePath: null,
        error: null,
      };
      jobs.set(job.id, job);
      waiting.push(job);
      next();
      return job;
    },
    get: (id: string) => jobs.get(id),
    list: () => [...jobs.values()],
    /** Puts a failed job at the end of the queue, as if new. Any other job is left as it is. */
    retry(id: string): Download | undefined {
      const job = jobs.get(id);
      if (job?.status === 'failed') {
        Object.assign(job, { status: 'queued', progress: 0, error: null });
        waiting.push(job);
        next();
      }
      return job;
    },
    /** Returns once the job is no longer running. A job that is already over is left as it is. */
    async cancel(id: string): Promise<Download | undefined> {
      if (active?.job.id === id) {
        const { job, abort, done } = active;
        abort.abort();
        await done;
        return job;
      }
      const job = jobs.get(id);
      const place = job ? waiting.indexOf(job) : -1;
      if (job && place >= 0) {
        waiting.splice(place, 1);
        job.status = 'cancelled';
      }
      return job;
    },
    /** Aborts the running download, forgets the waiting ones and waits until partial files are gone. */
    async stop(): Promise<void> {
      waiting.length = 0;
      active?.abort.abort();
      await active?.done;
    },
  };
}

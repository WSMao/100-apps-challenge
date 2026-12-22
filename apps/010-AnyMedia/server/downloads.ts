import { randomUUID } from 'node:crypto';
import { constants, copyFile, link, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Download } from '../shared/api.ts';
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

/** Moves the finished file out of its staging folder into the output folder. */
async function publish(staging: string, outputDir: string): Promise<string> {
  // A real file only: a link could point anywhere on the computer.
  const entries = await readdir(staging, { withFileTypes: true });
  const name = entries.find((entry) => entry.isFile() && entry.name.endsWith('.mp4'))?.name;
  if (!name) throw new ServiceError('download_failed');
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

/** Anything that is not yt-dlp's doing is the file system refusing us. */
function unexpected(error: unknown): ServiceError {
  console.error(error);
  return new ServiceError((error as NodeJS.ErrnoException).code ? 'output_unwritable' : 'download_failed');
}

export function createDownloads(settings: DownloadSettings) {
  const jobs = new Map<string, Download>();

  const running = new Map<Promise<void>, AbortController>();

  async function run(job: Download, signal: AbortSignal): Promise<void> {
    // Also refuses playlists, live streams and DRM before anything is fetched.
    job.title = (await inspectVideo(settings, job.url, signal)).title ?? '';
    signal.throwIfAborted();
    const outputDir = path.resolve((await settings.store.settings()).outputDir);
    await mkdir(outputDir, { recursive: true });
    // yt-dlp only ever writes here, so it cannot touch a file the user already has.
    const staging = await mkdtemp(path.join(outputDir, '.anymedia-'));
    try {
      await downloadVideo(settings, {
        url: job.url,
        height: job.height,
        folder: staging,
        ffmpegPath: settings.ffmpegPath,
        signal,
        // 100 means saved, so the download itself stops at 99.
        onProgress: (fraction) => (job.progress = Math.max(job.progress, Math.min(Math.floor(fraction * 100), 99))),
      });
      job.filePath = await publish(staging, outputDir);
      // The file is saved either way, so a history that cannot be written does not fail the job.
      await settings.store.record({ title: job.title, url: job.url, filePath: job.filePath }).catch(console.error);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
    job.progress = 100;
    job.status = 'completed';
  }

  return {
    start(input: unknown, height: unknown): Download {
      const job: Download = {
        id: randomUUID(),
        url: webAddress(input),
        title: null,
        height: chosenHeight(height),
        status: 'downloading',
        progress: 0,
        filePath: null,
        error: null,
      };
      jobs.set(job.id, job);
      const abort = new AbortController();
      const task: Promise<void> = run(job, abort.signal)
        .catch((error: unknown) => {
          // Only closing the service aborts, and then nobody is left to tell.
          if (abort.signal.aborted) return;
          const failure = error instanceof ServiceError ? error : unexpected(error);
          job.status = 'failed';
          job.error = { code: failure.code, message: failure.message };
        })
        .finally(() => running.delete(task));
      running.set(task, abort);
      return job;
    },
    get: (id: string) => jobs.get(id),
    /** Aborts every running download and waits until their partial files are gone. */
    async stop(): Promise<void> {
      for (const abort of running.values()) abort.abort();
      await Promise.all(running.keys());
    },
  };
}

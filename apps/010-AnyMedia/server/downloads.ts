import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { constants, copyFile, link, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Download, NewDownload, OutputMode } from '../shared/api.ts';
import { isCutMode, segmentProblem, type CutMode, type Segment } from '../shared/clip.ts';
import { styledName, titleInFileName } from '../shared/fileName.ts';
import { cutSegment, dropSound, joinClips, makePlayable, mustConvert, type Encoder } from './clip.ts';
import { ServiceError } from './errors.ts';
import type { Store } from './store.ts';
import { canRunFfmpeg } from './tools.ts';
import { inspectVideo, webAddress, type LatestLookup } from './videoInfo.ts';
import { downloadVideo, type YtDlpSettings } from './ytDlp.ts';

export interface DownloadSettings extends YtDlpSettings {
  store: Store;
  latestLookup: LatestLookup;
  ffmpegPath: string;
}

/** Puts `file` at `target`, failing with EEXIST rather than replacing what is there. */
async function linkOrCopy(file: string, target: string): Promise<void> {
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
  const found = await readdir(staging, { withFileTypes: true });
  const name = found.find((file) => file.isFile() && file.name.endsWith('.mp4'))?.name;
  if (!name) throw new ServiceError('download_failed');
  return name;
}

/** A finished file in the staging folder, and the name it should be saved under. */
interface Finished {
  file: string;
  name: string;
}

/** Moves a finished file out of its staging folder into the output folder. */
async function publish({ file, name }: Finished, outputDir: string): Promise<string> {
  const ext = '.mp4';
  // A title that starts with a dot would make a file Finder does not show.
  const stem = name.slice(0, -ext.length).replace(/^\.+/, '') || 'video';
  for (let copy = 1; ; copy++) {
    const target = path.join(outputDir, copy === 1 ? `${stem}${ext}` : `${stem} (${copy})${ext}`);
    try {
      await linkOrCopy(file, target);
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
  if (!Array.isArray(input)) throw new ServiceError('invalid_segment');
  return input.map((item: { start?: unknown; end?: unknown } | null) => {
    const segment = { start: item?.start as number, end: item?.end as number };
    const problem = segmentProblem(segment, null);
    if (problem) throw new ServiceError('invalid_segment', problem);
    return segment;
  });
}

function chosenOutput(input: unknown): OutputMode {
  if (input === undefined || input === null) return 'merged';
  if (input !== 'merged' && input !== 'separate') throw new ServiceError('invalid_output');
  return input;
}

function chosenCutMode(input: unknown): CutMode {
  if (input === undefined || input === null) return 'precise';
  if (!isCutMode(input)) throw new ServiceError('invalid_cut_mode');
  return input;
}

function chosenSound(input: unknown): boolean {
  if (input === undefined || input === null) return true;
  if (typeof input !== 'boolean') throw new ServiceError('invalid_output');
  return input;
}

/** Null when the site's own is to be used. */
function chosenTitle(input: unknown): string | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string' || input.length > 500 || titleInFileName(input) === '') throw new ServiceError('invalid_title');
  return input.trim();
}

const isOver = ({ status }: Download) => status !== 'queued' && status !== 'downloading';

/** Anything that is not yt-dlp's doing is the file system refusing us. */
function unexpected(error: unknown): ServiceError {
  console.error(error);
  return new ServiceError((error as NodeJS.ErrnoException).code ? 'output_unwritable' : 'download_failed');
}

export function createDownloads(settings: DownloadSettings) {
  const jobs = new Map<string, Download>();
  /** The titles typed by hand, by job. */
  const typedTitles = new Map<string, string>();
  /** The numbers given to files of a job, which a retry keeps. */
  const numbers = new Map<string, number>();

  // One job at a time; the others wait here in the order they were asked for.
  const waiting: Download[] = [];
  let active: { job: Download; abort: AbortController; done: Promise<void> } | null = null;

  /** Cuts with the Mac's video chip, or all over again without it: joined parts must not be a mix. */
  async function clip(job: Download, input: Finished, signal: AbortSignal, onProgress: (fraction: number) => void): Promise<Finished[]> {
    try {
      return await clipWith('chip', job, input, signal, onProgress);
    } catch (error) {
      const again = job.cutMode === 'precise' && error instanceof ServiceError && error.code === 'clip_failed';
      if (!again) throw error;
      return clipWith('software', job, input, signal, onProgress);
    }
  }

  /** Cuts the wanted segments of `input`, in the order given, and joins them unless each is wanted by itself. */
  async function clipWith(
    encoder: Encoder,
    { segments, output, cutMode, sound }: Download,
    { file: input, name }: Finished,
    signal: AbortSignal,
    onProgress: (fraction: number) => void,
  ): Promise<Finished[]> {
    const total = segments.reduce((sum, { start, end }) => sum + end - start, 0);
    // A folder of their own, so a part never has the same name as the video.
    const folder = await mkdtemp(path.join(path.dirname(input), 'parts-'));
    const parts: string[] = [];
    let done = 0;
    for (const [index, segment] of segments.entries()) {
      const part = path.join(folder, `${index + 1}.mp4`);
      const length = segment.end - segment.start;
      await cutSegment(settings.ffmpegPath, {
        input,
        output: part,
        segment,
        mode: cutMode,
        encoder,
        sound,
        signal,
        onProgress: (fraction) => onProgress((done + fraction * length) / total),
      });
      done += length;
      parts.push(part);
    }
    if (parts.length === 1) return [{ file: parts[0]!, name }];
    if (output === 'separate') {
      const stem = path.basename(name, '.mp4');
      return parts.map((file, index) => ({ file, name: `${stem} - ${index + 1}.mp4` }));
    }
    const joined = path.join(folder, 'joined.mp4');
    await joinClips(settings.ffmpegPath, { parts, output: joined, signal });
    return [{ file: joined, name }];
  }

  async function run(job: Download, signal: AbortSignal): Promise<void> {
    // Also refuses playlists, live streams and DRM before anything is fetched.
    const { outputDir: chosenDir, titleLanguage, fileName } = await settings.store.settings();
    const dump = settings.latestLookup.take(job.url) ?? (await inspectVideo(settings, job.url, titleLanguage, signal));
    const { title = '', duration = null } = dump;
    const typedTitle = typedTitles.get(job.id);
    job.title = typedTitle ?? title;
    signal.throwIfAborted();
    for (const segment of job.segments) {
      const problem = segmentProblem(segment, duration);
      if (problem) throw new ServiceError('invalid_segment', problem);
    }
    // Without it yt-dlp still exits 0, leaving picture and sound in separate files.
    if (!(await canRunFfmpeg(settings.ffmpegPath))) throw new ServiceError('ffmpeg_missing');
    signal.throwIfAborted();
    const outputDir = path.resolve(chosenDir);
    await mkdir(outputDir, { recursive: true });
    // yt-dlp only ever writes here, so it cannot touch a file the user already has.
    const staging = await mkdtemp(path.join(outputDir, '.anymedia-'));
    try {
      // 100 means saved, so the work itself stops at 99.
      const reach = (fraction: number) => (job.progress = Math.max(job.progress, Math.min(Math.floor(fraction * 100), 99)));
      // With a cut or a conversion to follow, the download is the first half.
      let share = job.segments.length ? 0.5 : 1;
      await downloadVideo(settings, {
        dump,
        titleLanguage,
        height: job.height,
        sound: job.sound,
        folder: staging,
        ffmpegPath: settings.ffmpegPath,
        signal,
        onCodec: (codec) => {
          if (mustConvert(codec)) share = 0.5;
        },
        onProgress: (fraction, bytesPerSecond) => {
          reach(fraction * share);
          job.bytesPerSecond = bytesPerSecond;
        },
      });
      job.bytesPerSecond = null;
      const downloaded = await downloadedFile(staging);
      const number = numbers.get(job.id) ?? (await settings.store.settings()).nextNumber;
      // A title typed for this very video goes before the one set for all of them.
      const stem = typedTitle
        ? styledName(titleInFileName(typedTitle), { ...fileName, title: '' }, new Date(), number)
        : styledName(path.parse(downloaded).name, fileName, new Date(), number);
      const name = `${stem}.mp4`;
      let finished: Finished[] = [{ file: path.join(staging, downloaded), name }];
      if (job.segments.length) {
        job.stage = 'cutting';
        finished = await clip(job, finished[0]!, signal, (fraction) => reach(share + fraction * (1 - share)));
      } else {
        // A precise cut plays in QuickTime already, and a fast one is never re-encoded.
        let { file } = finished[0]!;
        if (!job.sound) {
          const silent = path.join(await mkdtemp(path.join(staging, 'silent-')), 'silent.mp4');
          await dropSound(settings.ffmpegPath, { input: file, output: silent, signal });
          file = silent;
        }
        const playable = path.join(await mkdtemp(path.join(staging, 'playable-')), 'playable.mp4');
        const onProgress = (fraction: number) => {
          job.stage = 'converting';
          reach(share + fraction * (1 - share));
        };
        // A video that cannot be converted is still worth keeping as it came.
        if (await makePlayable(settings.ffmpegPath, { input: file, output: playable, signal, onProgress })) file = playable;
        finished = [{ file, name }];
      }
      // Past this point the files are the user's: a cancel that comes later changes nothing.
      signal.throwIfAborted();
      for (const [index, file] of finished.entries()) {
        // A retry keeps what an earlier try saved, unless it has been removed since.
        const earlier = job.filePaths[index];
        if (earlier && existsSync(earlier)) continue;
        const saved = await publish(file, outputDir);
        job.filePaths[index] = saved;
        job.filePath = job.filePaths[0]!;
        // Counted once something is saved, so a failed download leaves no gap.
        if (fileName.number && !numbers.has(job.id)) {
          numbers.set(job.id, number);
          await settings.store.useNumber(number).catch(console.error);
        }
        // The file is saved either way, so a history that cannot be written does not fail the job.
        await settings.store.addItem({ title: job.title, url: job.url, filePath: saved }).catch(console.error);
      }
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
    job.stage = 'downloading';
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
        job.bytesPerSecond = null;
        active = null;
        next();
      });
    active = { job, abort, done };
  }

  return {
    /** Names the jobs that were asked for before their video had been looked up. */
    nameJobs(url: string, title: string): void {
      for (const job of jobs.values()) if (job.url === url) job.title ??= title || null;
    },
    /** The request is as it came from outside, so every part of it is checked. */
    start(request: Partial<Record<keyof NewDownload, unknown>>): Download {
      const url = webAddress(request.url);
      const typedTitle = chosenTitle(request.title);
      const job: Download = {
        id: randomUUID(),
        url,
        title: typedTitle ?? settings.latestLookup.titleOf(url),
        height: chosenHeight(request.height),
        segments: chosenSegments(request.segments),
        output: chosenOutput(request.output),
        cutMode: chosenCutMode(request.cutMode),
        sound: chosenSound(request.sound),
        status: 'queued',
        stage: 'downloading',
        progress: 0,
        bytesPerSecond: null,
        filePath: null,
        filePaths: [],
        error: null,
      };
      if (typedTitle) typedTitles.set(job.id, typedTitle);
      jobs.set(job.id, job);
      waiting.push(job);
      next();
      return job;
    },
    get: (id: string) => jobs.get(id),
    list: () => [...jobs.values()],
    /** Forgets every job that is over, and the history. The files stay. */
    async clear(): Promise<void> {
      await settings.store.forget(() => true);
      for (const job of jobs.values()) if (isOver(job)) jobs.delete(job.id);
    },
    /** Forgets one job that is over, also in the history. The files stay. Any other job is left as it is. */
    async remove(id: string): Promise<Download | undefined> {
      const job = jobs.get(id);
      if (job && isOver(job)) {
        await settings.store.forget(({ filePath }) => job.filePaths.includes(filePath));
        // It may have been retried meanwhile.
        if (isOver(job)) jobs.delete(id);
      }
      return job;
    },
    /** Puts a failed job at the end of the queue, keeping what it saved. Any other job is left as it is. */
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
      const position = job ? waiting.indexOf(job) : -1;
      if (job && position >= 0) {
        waiting.splice(position, 1);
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

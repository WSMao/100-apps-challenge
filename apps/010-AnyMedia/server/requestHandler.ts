import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Download, Settings } from '../shared/api.ts';
import { isCutMode } from '../shared/clip.ts';
import { defaultLeap, isLeap } from '../shared/leap.ts';
import { isFileNameStyle, plainFileName } from '../shared/fileName.ts';
import { isDefaultHeight } from '../shared/quality.ts';
import { isTitleLanguage } from '../shared/titleLanguage.ts';
import path from 'node:path';
import { createDownloads } from './downloads.ts';
import { ServiceError } from './errors.ts';
import { isOwnRequest } from './localOnly.ts';
import { createMediaRelay, relayPrefix } from './mediaRelay.ts';
import { createFolderPicker } from './folderPicker.ts';
import { usableFolder } from './outputFolder.ts';
import { serveStatic } from './staticFiles.ts';
import { openFile } from './openFile.ts';
import { createStore } from './store.ts';
import { checkTools } from './tools.ts';
import { createLatestLookup, lookUpVideo } from './videoInfo.ts';
import type { YtDlpSettings } from './ytDlp.ts';

export interface RequestHandlerOptions {
  ytDlpPath: string;
  ffmpegPath?: string;
  lookupTimeoutMs?: number;
  outputDir: string;
  /** Where history and settings are kept. Without it they last only as long as the service. */
  dataDir?: string;
  /** Which addresses the preview relay may connect to. Public ones only, unless a test says otherwise. */
  relayAllowsAddress?: (address: string) => boolean;
  /** The command that opens files. */
  openerPath?: string;
  /** The command that asks for a folder, run as `osascript` is. */
  pickerPath?: string;
  /** The built interface. Absent when something else (Vite) serves it. */
  staticDir?: string;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
}

function sendDownload(res: ServerResponse, download: Download | undefined): void {
  if (download) sendJson(res, 200, { download });
  else res.writeHead(404).end();
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

/** The settings a request wants changed: at least one, each of them usable. */
async function checkedSettings(body: unknown): Promise<Partial<Settings>> {
  const { outputDir, titleLanguage, fileName, defaultHeight, cutMode, leap } = (body ?? {}) as Partial<Record<keyof Settings, unknown>>;
  if (titleLanguage !== undefined && !isTitleLanguage(titleLanguage)) throw new ServiceError('invalid_language');
  if (fileName !== undefined && !isFileNameStyle(fileName)) throw new ServiceError('invalid_file_name');
  if (defaultHeight !== undefined && !isDefaultHeight(defaultHeight)) throw new ServiceError('invalid_quality');
  if (cutMode !== undefined && !isCutMode(cutMode)) throw new ServiceError('invalid_cut_mode');
  if (leap !== undefined && !isLeap(leap)) throw new ServiceError('invalid_leap');
  const changes: Partial<Settings> = {
    ...(titleLanguage !== undefined && { titleLanguage }),
    ...(fileName !== undefined && { fileName: { prefix: fileName.prefix, title: fileName.title, suffix: fileName.suffix, date: fileName.date, number: fileName.number } }),
    ...(defaultHeight !== undefined && { defaultHeight }),
    ...(cutMode !== undefined && { cutMode }),
    ...(leap !== undefined && { leap: { size: leap.size, unit: leap.unit } }),
  };
  // Nothing at all is refused the way a missing folder is.
  if (outputDir !== undefined || Object.keys(changes).length === 0) changes.outputDir = await usableFolder(outputDir);
  return changes;
}

export function createRequestHandler(options: RequestHandlerOptions) {
  const { ytDlpPath, ffmpegPath = 'ffmpeg', lookupTimeoutMs = 60_000, relayAllowsAddress, outputDir, dataDir, staticDir, openerPath = '/usr/bin/open', pickerPath = '/usr/bin/osascript' } = options;
  const ytDlp = { ytDlpPath, lookupTimeoutMs };
  const relay = createMediaRelay(relayAllowsAddress);
  const store = createStore(dataDir, { outputDir: path.resolve(outputDir), titleLanguage: 'zh-TW', fileName: plainFileName, nextNumber: 1, defaultHeight: 1080, cutMode: 'precise', leap: defaultLeap });
  const pickFolder = createFolderPicker(pickerPath);
  const latestLookup = createLatestLookup();
  const downloads = createDownloads({ ...ytDlp, ffmpegPath, store, latestLookup });
  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      // A JSON content type forces other origins to send a preflight, which is never granted.
      const isJson = req.headers['content-type']?.startsWith('application/json');
      if (!isOwnRequest(req) || (req.method === 'POST' && !isJson)) throw new ServiceError('forbidden');
      if (req.method === 'GET' && req.url?.startsWith(relayPrefix)) return await relay.serve(req, res);
      if (req.method === 'GET' && req.url === '/api/tools') return sendJson(res, 200, await checkTools(ytDlpPath, ffmpegPath));
      if (req.method === 'GET' && req.url === '/api/downloads') return sendJson(res, 200, { downloads: downloads.list() });
      if (req.method === 'POST' && req.url === '/api/downloads') {
        const body = (await readJson(req)) as Parameters<typeof downloads.start>[0] | null;
        sendJson(res, 202, { download: downloads.start(body ?? {}) });
        return;
      }
      if (req.method === 'POST' && req.url === '/api/downloads/clear') {
        await downloads.clear();
        return sendJson(res, 200, { downloads: downloads.list() });
      }
      const cancelId = req.method === 'POST' && req.url?.match(/^\/api\/downloads\/([^/?]+)\/cancel$/)?.[1];
      if (cancelId) return sendDownload(res, await downloads.cancel(cancelId));
      const retryId = req.method === 'POST' && req.url?.match(/^\/api\/downloads\/([^/?]+)\/retry$/)?.[1];
      if (retryId) return sendDownload(res, downloads.retry(retryId));
      if (req.method === 'GET' && req.url === '/api/history') return sendJson(res, 200, { history: await store.history() });
      if (req.url === '/api/settings') {
        if (req.method === 'GET') return sendJson(res, 200, { settings: await store.settings() });
        if (req.method === 'POST') {
          const changes = await checkedSettings(await readJson(req));
          return sendJson(res, 200, { settings: await store.saveSettings(changes) });
        }
      }
      if (req.method === 'POST' && req.url === '/api/settings/pick-folder') {
        const settings = await store.settings();
        const picked = await pickFolder(settings.outputDir);
        if (picked === null) return sendJson(res, 200, { settings });
        return sendJson(res, 200, { settings: await store.saveSettings({ outputDir: await usableFolder(picked) }) });
      }
      if (req.method === 'POST' && req.url === '/api/files/open') {
        const { filePath, inFolder } = ((await readJson(req)) ?? {}) as { filePath?: unknown; inFolder?: unknown };
        // Only what was saved from here: nothing else on the computer can be opened this way.
        const saved = [...downloads.list().flatMap((job) => job.filePaths), ...(await store.history()).map((item) => item.filePath)];
        if (typeof filePath !== 'string' || !saved.includes(filePath)) throw new ServiceError('file_missing');
        await openFile(openerPath, filePath, inFolder === true);
        return sendJson(res, 200, {});
      }
      const removeId = req.method === 'POST' && req.url?.match(/^\/api\/downloads\/([^/?]+)\/remove$/)?.[1];
      if (removeId) return sendDownload(res, await downloads.remove(removeId));
      const forgetId = req.method === 'POST' && req.url?.match(/^\/api\/history\/([^/?]+)\/remove$/)?.[1];
      if (forgetId) {
        await store.forget(({ id }) => id === forgetId);
        return sendJson(res, 200, { history: await store.history() });
      }
      const id = req.method === 'GET' && req.url?.match(/^\/api\/downloads\/([^/?]+)$/)?.[1];
      if (id) {
        sendDownload(res, downloads.get(id));
        return;
      }
      if (req.method !== 'POST' || req.url !== '/api/video-info') {
        if (req.method === 'GET' && staticDir) await serveStatic(staticDir, req.url ?? '/', res);
        else res.writeHead(404).end();
        return;
      }
      const body = (await readJson(req)) as { url?: unknown } | null;
      const { titleLanguage } = await store.settings();
      const video = await lookUpVideo(ytDlp, { relay, latestLookup, titleLanguage }, body?.url);
      downloads.nameJobs(video.url, video.title);
      sendJson(res, 200, { video });
    } catch (error) {
      if (error instanceof ServiceError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message } });
        return;
      }
      // Nothing one request does may end the service: it would orphan the tools of every job.
      console.error(error);
      if (res.headersSent) res.destroy();
      else res.writeHead(500).end();
    }
  };
  return Object.assign(handle, { stop: downloads.stop });
}

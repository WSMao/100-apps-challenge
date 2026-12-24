import { useEffect, useState } from 'react';
import type { Download, HistoryItem } from '../shared/api.ts';
import { qualityName } from '../shared/quality.ts';
import { fetchHistory } from './api.ts';
import { cancel, isActive, retry } from './downloadQueue.ts';
import { ErrorAlert } from './ErrorAlert.tsx';
import { formatTime } from './formatDuration.ts';

const button = 'shrink-0 rounded-lg border border-slate-600 px-3 py-1 text-sm';
const row = 'space-y-1 py-3 first:pt-0 last:pb-0';

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

/** The title leads to the page the video came from. */
function Title({ title, url }: { title: string | null; url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" title={url} className="font-medium break-all hover:text-sky-400 hover:underline">
      {title || url}
    </a>
  );
}

/** Where a finished download went, and when. */
function Saved({ filePaths, savedAt }: { filePaths: string[]; savedAt?: string }) {
  return (
    <div className="space-y-1 text-sm break-all">
      {filePaths.map((filePath) => (
        <p key={filePath}>已儲存：{filePath}</p>
      ))}
      {savedAt && <p className="text-slate-400">{new Date(savedAt).toLocaleString()}</p>}
    </div>
  );
}

function DownloadItem({ download, savedAt }: { download: Download; savedAt?: string }) {
  const { id, status, progress, bytesPerSecond } = download;
  return (
    <li className={row}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 break-all">
          <Title title={download.title} url={download.url} />
          <span className="ml-2 text-sm text-slate-400">{qualityName(download.height)}</span>
          {download.segments.map(({ start, end }, index) => (
            // The same times can be listed twice, so only the place in the list tells them apart.
            <span key={index} className="ml-2 text-sm text-slate-400 tabular-nums">
              片段 {formatTime(start)}–{formatTime(end)}
            </span>
          ))}
          {download.segments.length > 1 && (
            <span className="ml-2 text-sm text-slate-400">{download.output === 'separate' ? '每段一檔' : '合併成一檔'}</span>
          )}
          {download.cutMode === 'fast' && download.segments.length > 0 && (
            <span className="ml-2 text-sm text-slate-400">快速模式</span>
          )}
        </p>
        {isActive(download) && (
          <button type="button" onClick={() => void cancel(id)} className={button}>
            取消
          </button>
        )}
        {status === 'failed' && (
          <button type="button" onClick={() => void retry(id)} className={button}>
            重試
          </button>
        )}
      </div>
      {isActive(download) && (
        <>
          <progress
            aria-label="下載進度"
            max={100}
            value={progress}
            className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-slate-700 [&::-moz-progress-bar]:bg-sky-500 [&::-webkit-progress-bar]:bg-slate-700 [&::-webkit-progress-value]:bg-sky-500"
          />
          <p className="text-sm text-slate-400 tabular-nums">
            {status === 'queued'
              ? '等待中'
              : `下載中 ${progress}%${bytesPerSecond === null ? '' : `・${megabytes(bytesPerSecond)} MB/s`}`}
          </p>
        </>
      )}
      {status === 'completed' && <Saved filePaths={download.filePaths} savedAt={savedAt} />}
      {status === 'cancelled' && <p className="text-sm text-slate-400">已取消</p>}
      {download.error && <ErrorAlert>{download.error.message}</ErrorAlert>}
    </li>
  );
}

/** What is being downloaded on top, then what ended, newest first, back through earlier runs. */
export function DownloadList({ downloads, problem }: { downloads: Download[] | null; problem: string | null }) {
  const [history, setHistory] = useState<HistoryItem[] | null>(null);
  const [historyProblem, setHistoryProblem] = useState<string | null>(null);
  const completed = downloads?.filter(({ status }) => status === 'completed').length;

  // Asked again after each finished download, which adds to it.
  useEffect(() => {
    let current = true;
    fetchHistory().then(
      (items) => {
        if (!current) return;
        setHistory(items);
        setHistoryProblem(null);
      },
      (error: Error) => current && setHistoryProblem(error.message),
    );
    return () => void (current = false);
  }, [completed]);

  const all = downloads ?? [];
  const active = [
    ...all.filter(({ status }) => status === 'downloading'),
    ...all.filter(({ status }) => status === 'queued'),
  ];
  const ended = all.filter((download) => !isActive(download)).reverse();
  // This run's downloads are listed from the queue, which knows more about them.
  const listed = new Set(all.flatMap(({ filePaths }) => filePaths));
  const earlier = history?.filter(({ filePath }) => !listed.has(filePath)) ?? [];
  const savedAt = (download: Download) => history?.find(({ filePath }) => filePath === download.filePath)?.savedAt;

  return (
    <>
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
      {historyProblem && <ErrorAlert>{historyProblem}</ErrorAlert>}
      {downloads && history && all.length + earlier.length === 0 && <p>還沒有下載項目。</p>}
      <ul className="divide-y divide-slate-700">
        {[...active, ...ended].map((download) => (
          <DownloadItem key={download.id} download={download} savedAt={savedAt(download)} />
        ))}
        {earlier.map((item) => (
          <li key={item.id} className={row}>
            <p>
              <Title title={item.title} url={item.url} />
            </p>
            <Saved filePaths={[item.filePath]} savedAt={item.savedAt} />
          </li>
        ))}
      </ul>
    </>
  );
}

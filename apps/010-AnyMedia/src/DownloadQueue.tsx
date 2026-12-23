import type { Download } from '../shared/api.ts';
import { cancel, retry, useDownloadQueue } from './downloadQueue.ts';
import { ErrorAlert } from './ErrorAlert.tsx';
import { formatTime } from './formatDuration.ts';

const button = 'shrink-0 rounded-lg border border-slate-600 px-3 py-1 text-sm';

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

function DownloadItem({ download }: { download: Download }) {
  const { id, status, progress, bytesPerSecond } = download;
  return (
    <li className="space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 break-all">
          {download.title ?? download.url}
          <span className="ml-2 text-sm text-slate-400">{download.height === null ? '最高畫質' : `${download.height}p`}</span>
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
        {(status === 'queued' || status === 'downloading') && (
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
      {status === 'queued' && <p className="text-sm text-slate-400">等待中</p>}
      {status === 'downloading' && (
        <div className="space-y-1">
          <progress aria-label="下載進度" max={100} value={progress} className="w-full" />
          <p className="text-sm text-slate-400 tabular-nums">
            下載中 {progress}%{bytesPerSecond !== null && `・${megabytes(bytesPerSecond)} MB/s`}
          </p>
        </div>
      )}
      {status === 'completed' &&
        download.filePaths.map((filePath) => (
          <p key={filePath} className="text-sm break-all">
            已儲存：{filePath}
          </p>
        ))}
      {status === 'cancelled' && <p className="text-sm text-slate-400">已取消</p>}
      {download.error && <ErrorAlert>{download.error.message}</ErrorAlert>}
    </li>
  );
}

export function DownloadQueue() {
  const { downloads, problem } = useDownloadQueue();
  if (downloads.length === 0 && !problem) return null;
  return (
    <section aria-label="下載佇列" className="space-y-2">
      <h2 className="text-lg font-semibold">下載佇列</h2>
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
      <ul className="space-y-2">
        {downloads.map((download) => (
          <DownloadItem key={download.id} download={download} />
        ))}
      </ul>
    </section>
  );
}

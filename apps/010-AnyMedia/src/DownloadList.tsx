import { useEffect, useState } from 'react';
import type { Download, HistoryItem } from '../shared/api.ts';
import { qualityName } from '../shared/quality.ts';
import { fetchHistory, openFile, removeHistoryItem } from './api.ts';
import { cancel, clear, isActive, remove, retry } from './downloadQueue.ts';
import { ErrorAlert } from './ErrorAlert.tsx';
import { formatTime } from './formatDuration.ts';

const button = 'shrink-0 rounded-lg border border-line px-3 py-1 text-sm';
const row = 'space-y-1 py-3 first:pt-0 last:pb-0';

const megabytes = (bytes: number) => (bytes / 1_000_000).toFixed(1);

/** The title leads to the page the video came from. */
function Title({ title, url }: { title: string | null; url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" title={url} className="font-medium break-all hover:text-accent hover:underline">
      {title || url}
    </a>
  );
}

/** A saved file: its path opens it, the button shows it in Finder. */
function SavedFile({ filePath }: { filePath: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const open = (inFolder: boolean) =>
    openFile(filePath, inFolder).then(
      () => setProblem(null),
      (error: Error) => setProblem(error.message),
    );
  return (
    <>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-60 break-all">
          已儲存：
          <button
            type="button"
            title="開啟影片"
            onClick={() => void open(false)}
            className="inline cursor-pointer text-left break-all text-accent hover:underline"
          >
            {filePath}
          </button>
        </p>
        <button type="button" onClick={() => void open(true)} className={button}>
          開啟檔案位置
        </button>
      </div>
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </>
  );
}

/** Where a finished download went, and when. */
function Saved({ filePaths, savedAt }: { filePaths: string[]; savedAt?: string }) {
  return (
    <div className="space-y-1 text-sm">
      {filePaths.map((filePath) => (
        <SavedFile key={filePath} filePath={filePath} />
      ))}
      {savedAt && <p className="text-muted">{new Date(savedAt).toLocaleString()}</p>}
    </div>
  );
}

const stageNames = { downloading: '下載中', cutting: '剪輯中', converting: '轉檔中' };

function DownloadItem({ download, savedAt }: { download: Download; savedAt?: string }) {
  const { id, status, stage, progress, bytesPerSecond } = download;
  return (
    <li className={row}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 break-all">
          <Title title={download.title} url={download.url} />
          <span className="ml-2 text-sm text-muted">{qualityName(download.height)}</span>
          {download.segments.map(({ start, end }, index) => (
            // The same times can be listed twice, so only the place in the list tells them apart.
            <span key={index} className="ml-2 text-sm text-muted tabular-nums">
              片段 {formatTime(start)}–{formatTime(end)}
            </span>
          ))}
          {download.segments.length > 1 && (
            <span className="ml-2 text-sm text-muted">{download.output === 'separate' ? '每段各存一支' : '接成一支影片'}</span>
          )}
          {download.cutMode === 'fast' && download.segments.length > 0 && (
            <span className="ml-2 text-sm text-muted">快速模式</span>
          )}
          {!download.sound && <span className="ml-2 text-sm text-muted">無聲音</span>}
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
        {!isActive(download) && <RemoveButton onRemove={() => void remove(id)} />}
      </div>
      {isActive(download) && (
        <>
          <progress
            aria-label="下載進度"
            max={100}
            value={progress}
            className="block h-1.5 w-full appearance-none overflow-hidden rounded-full bg-line [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-accent"
          />
          <p className="text-sm text-muted tabular-nums">
            {status === 'queued'
              ? '等待中'
              : `${stageNames[stage]} ${progress}%${bytesPerSecond === null ? '' : `・${megabytes(bytesPerSecond)} MB/s`}`}
          </p>
        </>
      )}
      {status === 'completed' && <Saved filePaths={download.filePaths} savedAt={savedAt} />}
      {status === 'cancelled' && <p className="text-sm text-muted">已取消</p>}
      {download.error && <ErrorAlert>{download.error.message}</ErrorAlert>}
    </li>
  );
}

function RemoveButton({ onRemove }: { onRemove(): void }) {
  return (
    <button type="button" title="從清單移除，影片檔案會保留" onClick={onRemove} className={button}>
      移除紀錄
    </button>
  );
}

/** Clearing cannot be undone, so it takes a second click. */
function ClearButton({ onClear }: { onClear(): void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      // Away from the buttons of the list, which are on the right.
      <div className="flex">
        <button type="button" onClick={() => setAsking(true)} className={button}>
          清除全部
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p>清除所有已結束的項目？影片檔案會保留。</p>
      <button type="button" onClick={() => setAsking(false)} className={button}>
        不要
      </button>
      <button
        type="button"
        autoFocus
        onClick={() => {
          setAsking(false);
          onClear();
        }}
        className="shrink-0 rounded-lg bg-red-700 px-3 py-1 text-sm"
      >
        確定清除
      </button>
    </div>
  );
}

/** What is being downloaded on top, then what ended, newest first, back through earlier runs. */
export function DownloadList({ downloads, problem }: { downloads: Download[] | null; problem: string | null }) {
  const [history, setHistory] = useState<HistoryItem[] | null>(null);
  const [historyProblem, setHistoryProblem] = useState<string | null>(null);
  const [cleared, setCleared] = useState(0);
  const completed = downloads?.filter(({ status }) => status === 'completed').length;

  // Asked again after each finished download, which adds to it, and after clearing.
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
  }, [completed, cleared]);

  async function removeEarlier(id: string) {
    try {
      setHistory(await removeHistoryItem(id));
      setHistoryProblem(null);
    } catch (error) {
      setHistoryProblem((error as Error).message);
    }
  }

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
      {ended.length + earlier.length > 0 && <ClearButton onClear={() => void clear().then(() => setCleared((times) => times + 1))} />}
      {downloads && history && all.length + earlier.length === 0 && <p>還沒有下載項目。</p>}
      <ul className="divide-y divide-line">
        {[...active, ...ended].map((download) => (
          <DownloadItem key={download.id} download={download} savedAt={savedAt(download)} />
        ))}
        {earlier.map((item) => (
          <li key={item.id} className={row}>
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1">
                <Title title={item.title} url={item.url} />
              </p>
              <RemoveButton onRemove={() => void removeEarlier(item.id)} />
            </div>
            <Saved filePaths={[item.filePath]} savedAt={item.savedAt} />
          </li>
        ))}
      </ul>
    </>
  );
}

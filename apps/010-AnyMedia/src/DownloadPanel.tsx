import { useEffect, useState } from 'react';
import type { Download, VideoInfo } from '../shared/api.ts';
import type { Segment } from '../shared/clip.ts';
import { fetchDownload, startDownload } from './api.ts';

/** `segments` is null while the clip times cannot be downloaded. */
export function DownloadPanel({ video, segments }: { video: VideoInfo; segments: Segment[] | null }) {
  const [height, setHeight] = useState('');
  const [starting, setStarting] = useState(false);
  const [download, setDownload] = useState<Download | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const running = download?.status === 'downloading';

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(async () => {
      try {
        setDownload(await fetchDownload(download.id));
        setProblem(null);
      } catch (error) {
        setProblem((error as Error).message);
        setDownload({ ...download }); // ask again
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [download, running]);

  async function begin() {
    if (!segments) return;
    setStarting(true);
    setDownload(null);
    setProblem(null);
    try {
      setDownload(await startDownload(video.url, height === '' ? null : Number(height), segments));
    } catch (error) {
      setProblem((error as Error).message);
    }
    setStarting(false);
  }

  const failure = problem ?? download?.error?.message;

  return (
    <div className="space-y-3 border-t border-slate-700 pt-3">
      <div className="flex gap-2">
        <select
          aria-label="下載畫質"
          value={height}
          onChange={(event) => setHeight(event.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2"
        >
          <option value="">最高畫質</option>
          {video.qualities.map((quality) => (
            <option key={quality.height} value={quality.height}>
              {quality.height}p
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={begin}
          disabled={starting || running || !segments}
          className="rounded-lg bg-sky-600 px-4 py-2 font-medium disabled:opacity-50"
        >
          {segments?.length === 0 ? '下載影片' : '下載片段'}
        </button>
      </div>
      {running && (
        <div className="space-y-1">
          <progress aria-label="下載進度" max={100} value={download.progress} className="w-full" />
          <p className="text-sm text-slate-400">下載中 {download.progress}%</p>
        </div>
      )}
      {download?.status === 'completed' && <p className="text-sm break-all">已儲存：{download.filePath}</p>}
      {failure && (
        <p role="alert" className="rounded-lg border border-red-800 bg-red-950 p-3">
          {failure}
        </p>
      )}
    </div>
  );
}

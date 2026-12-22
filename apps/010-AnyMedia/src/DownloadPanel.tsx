import { useState } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import { enqueue } from './downloadQueue.ts';

export function DownloadPanel({ video }: { video: VideoInfo }) {
  const [height, setHeight] = useState('');
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function begin() {
    setStarting(true);
    setProblem(null);
    try {
      await enqueue(video.url, height === '' ? null : Number(height));
    } catch (error) {
      setProblem((error as Error).message);
    }
    setStarting(false);
  }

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
          disabled={starting}
          className="rounded-lg bg-sky-600 px-4 py-2 font-medium disabled:opacity-50"
        >
          下載影片
        </button>
      </div>
      {problem && (
        <p role="alert" className="rounded-lg border border-red-800 bg-red-950 p-3">
          {problem}
        </p>
      )}
    </div>
  );
}

import { useState } from 'react';
import type { VideoInfo } from '../shared/api.ts';
import type { Segment } from '../shared/clip.ts';
import type { ClipChoices } from './ClipOptions.tsx';
import { enqueue } from './downloadQueue.ts';
import { ErrorAlert } from './ErrorAlert.tsx';
import { OutputFolder } from './OutputFolder.tsx';

interface Props {
  video: VideoInfo;
  /** Null while the clip times cannot be downloaded. */
  segments: Segment[] | null;
  choices: ClipChoices;
}

export function DownloadPanel({ video, segments, choices }: Props) {
  const [height, setHeight] = useState('');
  const [starting, setStarting] = useState(false);
  const [added, setAdded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function begin() {
    if (!segments) return;
    setStarting(true);
    setProblem(null);
    setAdded(false);
    try {
      await enqueue({ url: video.url, height: height === '' ? null : Number(height), segments, ...choices });
      setAdded(true);
    } catch (error) {
      setProblem((error as Error).message);
    }
    setStarting(false);
  }

  return (
    <div className="space-y-3 border-t border-slate-700 pt-3">
      <OutputFolder />
      <div className="flex gap-2">
        <select
          aria-describedby="quality-note"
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
          disabled={starting || !segments}
          className="rounded-lg bg-sky-600 px-4 py-2 font-medium disabled:opacity-50"
        >
          {segments?.length === 0 ? '下載影片' : '下載片段'}
        </button>
      </div>
      {added && (
        <p role="status" className="text-sm text-sky-300">
          已加入下載，點右上角的下載圖示查看進度。
        </p>
      )}
      <p id="quality-note" className="text-sm text-slate-400">
        較高畫質（通常高於 1080p）可能是 VP9 / AV1 編碼，QuickTime 可能無法播放。
      </p>
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </div>
  );
}

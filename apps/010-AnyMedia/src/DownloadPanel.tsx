import { useState } from 'react';
import type { OutputMode, VideoInfo } from '../shared/api.ts';
import type { CutMode, Segment } from '../shared/clip.ts';
import { CutModeField } from './CutModeField.tsx';
import { enqueue } from './downloadQueue.ts';
import { OutputField } from './OutputField.tsx';

/** `segments` is null while the clip times cannot be downloaded. */
export function DownloadPanel({ video, segments }: { video: VideoInfo; segments: Segment[] | null }) {
  const [height, setHeight] = useState('');
  const [cutMode, setCutMode] = useState<CutMode>('precise');
  const [output, setOutput] = useState<OutputMode>('merged');
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function begin() {
    if (!segments) return;
    setStarting(true);
    setProblem(null);
    try {
      await enqueue(video.url, height === '' ? null : Number(height), segments, cutMode, output);
    } catch (error) {
      setProblem((error as Error).message);
    }
    setStarting(false);
  }

  return (
    <div className="space-y-3 border-t border-slate-700 pt-3">
      {segments && segments.length > 1 && <OutputField output={output} onChange={setOutput} />}
      {segments?.length !== 0 && <CutModeField mode={cutMode} onChange={setCutMode} />}
      <p id="quality-note" className="text-sm text-slate-400">
        較高畫質（通常高於 1080p）可能是 VP9 / AV1 編碼，QuickTime 可能無法播放。
      </p>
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
      {problem && (
        <p role="alert" className="rounded-lg border border-red-800 bg-red-950 p-3">
          {problem}
        </p>
      )}
    </div>
  );
}

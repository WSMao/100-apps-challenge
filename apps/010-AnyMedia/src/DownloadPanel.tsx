import { useState } from 'react';
import type { OutputMode, VideoInfo } from '../shared/api.ts';
import type { CutMode, Segment } from '../shared/clip.ts';
import { enqueue } from './downloadQueue.ts';
import { ErrorAlert } from './ErrorAlert.tsx';
import { RadioField } from './RadioField.tsx';

const outputs = [
  ['merged', '合併成一檔'],
  ['separate', '每段一檔'],
] as const;

const cutModes = [
  ['precise', '精準'],
  ['fast', '快速'],
] as const;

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
      await enqueue({ url: video.url, height: height === '' ? null : Number(height), segments, output, cutMode });
    } catch (error) {
      setProblem((error as Error).message);
    }
    setStarting(false);
  }

  return (
    <div className="space-y-3 border-t border-slate-700 pt-3">
      {segments && segments.length > 1 && <RadioField legend="輸出方式" options={outputs} value={output} onChange={setOutput} />}
      {segments?.length !== 0 && (
        <RadioField legend="裁切模式" options={cutModes} value={cutMode} onChange={setCutMode}>
          <p className="text-sm text-slate-400">
            {cutMode === 'precise'
              ? '重新編碼，準確切在指定時間。'
              : '不重新編碼，速度快；起訖點可能偏移數秒（起點會退到前一個關鍵畫格）。保留原編碼，部分影片 QuickTime 可能無法播放。'}
          </p>
        </RadioField>
      )}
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
      {problem && <ErrorAlert>{problem}</ErrorAlert>}
    </div>
  );
}

import type { CutMode } from '../shared/clip.ts';

const modes = [
  ['precise', '精準'],
  ['fast', '快速'],
] as const;

export function CutModeField({ mode, onChange }: { mode: CutMode; onChange(mode: CutMode): void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm text-slate-400">裁切模式</legend>
      <div className="flex gap-4">
        {modes.map(([value, label]) => (
          <label key={value} className="flex items-center gap-1">
            <input type="radio" name="cut-mode" checked={mode === value} onChange={() => onChange(value)} />
            {label}
          </label>
        ))}
      </div>
      <p className="text-sm text-slate-400">
        {mode === 'precise'
          ? '重新編碼，準確切在指定時間。'
          : '不重新編碼，速度快；起訖點可能偏移數秒（起點會退到前一個關鍵畫格）。保留原編碼，部分影片 QuickTime 可能無法播放。'}
      </p>
    </fieldset>
  );
}

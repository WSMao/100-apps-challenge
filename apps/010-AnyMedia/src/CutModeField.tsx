import type { CutMode } from '../shared/clip.ts';
import { HelpNote } from './HelpNote.tsx';

/** How parts are cut out of a video. */
export function CutModeField({ value, onChange }: { value: CutMode; onChange(mode: CutMode): void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <label className="flex items-center gap-2 font-semibold">
        裁切模式
        <select
          value={value}
          onChange={(event) => onChange(event.target.value as CutMode)}
          className="rounded-lg border border-line bg-ground px-2 py-1 font-normal"
        >
          <option value="precise">精準</option>
          <option value="fast">快速</option>
        </select>
      </label>
      <HelpNote about="裁切模式">
        精準：重新編碼，準確切在指定時間。快速：不重新編碼，但起訖點可能偏移數秒，部分影片 QuickTime 可能無法播放。
      </HelpNote>
    </div>
  );
}

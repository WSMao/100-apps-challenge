import { defaultHeights, qualityName, type DefaultHeight } from '../shared/quality.ts';
import { HelpNote } from './HelpNote.tsx';

/** The quality used unless another is picked for a video. */
export function DefaultQualityField({ value, onChange }: { value: DefaultHeight; onChange(height: DefaultHeight): void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <label className="flex items-center gap-2 font-semibold">
        預設畫質
        <select
          value={String(value)}
          onChange={(event) => onChange(defaultHeights.find((height) => String(height) === event.target.value)!)}
          className="rounded-lg border border-slate-600 bg-slate-950 px-2 py-1 font-normal"
        >
          {defaultHeights.map((height) => (
            <option key={String(height)} value={String(height)}>
              {qualityName(height)}
            </option>
          ))}
        </select>
      </label>
      <HelpNote about="預設畫質">影片沒有這個畫質時，改用較低畫質中最高的。</HelpNote>
    </div>
  );
}

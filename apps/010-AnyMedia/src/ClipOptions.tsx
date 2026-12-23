import type { OutputMode } from '../shared/api.ts';
import type { CutMode } from '../shared/clip.ts';
import { RadioField } from './RadioField.tsx';

const outputs = [
  ['merged', '合併成一檔'],
  ['separate', '每段一檔'],
] as const;

const cutModes = [
  ['precise', '精準'],
  ['fast', '快速'],
] as const;

/** How the segments are cut and saved. */
export interface ClipChoices {
  output: OutputMode;
  cutMode: CutMode;
}

interface Props {
  choices: ClipChoices;
  onChange(choices: ClipChoices): void;
  /** Whether there is more than one segment to join. */
  several: boolean;
}

export function ClipOptions({ choices, onChange, several }: Props) {
  const { output, cutMode } = choices;
  return (
    <>
      {several && (
        <RadioField legend="輸出方式" options={outputs} value={output} onChange={(output) => onChange({ ...choices, output })} />
      )}
      <RadioField legend="裁切模式" options={cutModes} value={cutMode} onChange={(cutMode) => onChange({ ...choices, cutMode })}>
        <p className="text-sm text-slate-400">
          {cutMode === 'precise'
            ? '重新編碼，準確切在指定時間。'
            : '不重新編碼，速度快；起訖點可能偏移數秒（起點會退到前一個關鍵畫格）。保留原編碼，部分影片 QuickTime 可能無法播放。'}
        </p>
      </RadioField>
    </>
  );
}

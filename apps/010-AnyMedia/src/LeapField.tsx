import { useState } from 'react';
import { isLeap, maxLeap, type Leap } from '../shared/leap.ts';

const control = 'rounded-lg border border-line bg-ground px-2 py-1 text-ink';

/** How far Shift with an arrow key moves on the timeline. Saved as it is changed. */
export function LeapField({ value, onChange }: { value: Leap; onChange(leap: Leap): void }) {
  const [size, setSize] = useState(String(value.size));
  const usable = isLeap({ ...value, size: Number(size) });
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 font-semibold">
        多格移動 <span className="ml-2 text-accent">⇧← ⇧→</span>
      </legend>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={1}
          max={maxLeap}
          aria-label="移動多少"
          value={size}
          onChange={(event) => {
            const typed = event.target.value;
            setSize(typed);
            const leap = { ...value, size: Number(typed) };
            if (isLeap(leap)) onChange(leap);
          }}
          className={`w-24 ${control}`}
        />
        <select
          aria-label="單位"
          value={value.unit}
          onChange={(event) => onChange({ ...value, unit: event.target.value as Leap['unit'] })}
          className={control}
        >
          <option value="frames">影格</option>
          <option value="seconds">秒</option>
        </select>
      </div>
      {!usable && (
        <p role="alert" className="text-danger">
          請填 1 到 {maxLeap} 的整數。
        </p>
      )}
    </fieldset>
  );
}

import type { OutputMode } from '../shared/api.ts';

const outputs = [
  ['merged', '合併成一檔'],
  ['separate', '每段一檔'],
] as const;

export function OutputField({ output, onChange }: { output: OutputMode; onChange(output: OutputMode): void }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm text-slate-400">輸出方式</legend>
      <div className="flex gap-4">
        {outputs.map(([value, label]) => (
          <label key={value} className="flex items-center gap-1">
            <input type="radio" name="output" checked={output === value} onChange={() => onChange(value)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

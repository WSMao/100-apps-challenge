import type { ReactNode } from 'react';

interface Props<T extends string> {
  legend: string;
  /** Each option and what it is called on screen. */
  options: readonly (readonly [T, string])[];
  value: T;
  onChange(value: NoInfer<T>): void;
  /** A note under the options. */
  children?: ReactNode;
}

/** One choice out of a few. */
export function RadioField<T extends string>({ legend, options, value, onChange, children }: Props<T>) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm text-slate-400">{legend}</legend>
      <div className="flex gap-4">
        {options.map(([option, label]) => (
          <label key={option} className="flex items-center gap-1">
            <input type="radio" name={legend} checked={value === option} onChange={() => onChange(option)} />
            {label}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

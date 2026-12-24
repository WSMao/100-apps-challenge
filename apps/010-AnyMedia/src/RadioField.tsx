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
      <legend className="text-sm text-muted">{legend}</legend>
      <div className="flex flex-wrap gap-x-5">
        {options.map(([option, label]) => (
          <label key={option} className="flex min-h-11 items-center gap-2.5">
            <input type="radio" name={legend} checked={value === option} onChange={() => onChange(option)} className="size-4.5 accent-accent" />
            {label}
          </label>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

/** A distance on the timeline, as the person set it. */
export interface Leap {
  size: number;
  unit: 'frames' | 'seconds';
}

export const maxLeap = 999;

export const defaultLeap: Leap = { size: 10, unit: 'frames' };

export function isLeap(value: unknown): value is Leap {
  const { size, unit } = (value ?? {}) as Partial<Record<keyof Leap, unknown>>;
  return Number.isInteger(size) && (size as number) >= 1 && (size as number) <= maxLeap && (unit === 'frames' || unit === 'seconds');
}

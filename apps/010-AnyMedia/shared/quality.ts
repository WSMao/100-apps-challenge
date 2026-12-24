import type { Quality } from './api.ts';

/** What can be set as the default quality. Null means the highest there is. */
export const defaultHeights = [null, 2160, 1440, 1080, 720, 480, 360] as const;

export type DefaultHeight = (typeof defaultHeights)[number];

export const isDefaultHeight = (value: unknown): value is DefaultHeight => defaultHeights.some((height) => height === value);

export const qualityName = (height: number | null) => (height === null ? '最高畫質' : `${height}p`);

/** The best a video offers without going over the default, or else the closest above it. Null means the highest. */
export function preferredHeight(qualities: Quality[], limit: number | null): number | null {
  if (limit === null) return null;
  const highestFirst = qualities.map(({ height }) => height).sort((a, b) => b - a);
  return highestFirst.find((height) => height <= limit) ?? highestFirst.at(-1) ?? null;
}

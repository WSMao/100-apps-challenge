/**
 * Recognized style to the nearest existing Style fields (spec #253, #306). Pure.
 * Path: src/imageToGraphic/diagramStyle.ts
 *
 * Colors become `#rrggbb`, line styles are limited to solid / dashed / dotted, widths are clamped. Anything the
 * model gave that cannot be mapped is dropped and reported through `skipped`, never thrown.
 */
import type { NeuroNodeData } from '../types/index.ts';
import type { RecognizedEdge, RecognizedGroup, RecognizedNode } from '../ai/recognition/types.ts';

const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;
type LineStyle = (typeof LINE_STYLES)[number];

export const MIN_LINE_WIDTH = 1;
export const MAX_LINE_WIDTH = 8;

/** `#rgb`, `#rrggbb` or `#rrggbbaa` (alpha dropped) to `#rrggbb`; anything else is undefined. */
export function normalizeColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const long = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(text);
  return long ? `#${long[1]}` : undefined;
}

/** A readable text color (dark or light) for text on `background` (`#rrggbb`). */
export function readableTextOn(background: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16) / 255);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance < 0.5 ? '#ffffff' : '#0f172a';
}

const clampWidth = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(MAX_LINE_WIDTH, Math.max(MIN_LINE_WIDTH, Math.round(value))) : undefined;

const lineStyleOf = (value: unknown): LineStyle | undefined =>
  (LINE_STYLES as readonly unknown[]).includes(value) ? (value as LineStyle) : undefined;

function color(value: unknown, what: string, skipped: string[]): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const normalized = normalizeColor(value);
  if (!normalized) skipped.push(`${what}: color "${String(value)}" is not a hex color, left at the default`);
  return normalized;
}

function lineStyle(value: unknown, what: string, skipped: string[]): LineStyle | undefined {
  if (value === undefined || value === null) return undefined;
  const style = lineStyleOf(value);
  if (!style) skipped.push(`${what}: line style "${String(value)}" is not solid, dashed or dotted, left at the default`);
  return style;
}

/** Style fields of a Shape. Only the fields the picture showed are set, so the defaults stay for the rest. */
export function nodeStyleData(item: RecognizedNode, skipped: string[]): Partial<NeuroNodeData> {
  const what = `node "${item.id}"`;
  const backgroundColor = color(item.fill, what, skipped);
  const textColor = color(item.textColor, what, skipped) ?? (backgroundColor ? readableTextOn(backgroundColor) : undefined);
  const borderColor = color(item.borderColor, what, skipped);
  const borderWidth = clampWidth(item.borderWidth);
  const borderStyle = lineStyle(item.borderStyle, what, skipped);
  return {
    ...(backgroundColor ? { backgroundColor } : {}),
    ...(textColor ? { color: textColor } : {}),
    ...(borderColor ? { borderColor } : {}),
    ...(borderWidth !== undefined ? { borderWidth } : {}),
    ...(borderStyle ? { borderStyle } : {}),
  };
}

/** Style fields of a Frame (a group). */
export function groupStyleData(item: RecognizedGroup, skipped: string[]): Partial<NeuroNodeData> {
  const what = `group "${item.id}"`;
  const backgroundColor = color(item.fill, what, skipped);
  const borderColor = color(item.borderColor, what, skipped);
  return {
    ...(backgroundColor ? { backgroundColor } : {}),
    ...(borderColor ? { borderColor } : {}),
  };
}

/** Style fields of a Connector. */
export function edgeStyleData(item: RecognizedEdge, skipped: string[]): { lineStyle?: LineStyle; color?: string; strokeWidth?: number } {
  const what = `connector ${item.from} -> ${item.to}`;
  const edgeColor = color(item.color, what, skipped);
  const strokeWidth = clampWidth(item.width);
  const style = lineStyle(item.lineStyle, what, skipped);
  return {
    ...(style ? { lineStyle: style } : {}),
    ...(edgeColor ? { color: edgeColor } : {}),
    ...(strokeWidth !== undefined ? { strokeWidth } : {}),
  };
}

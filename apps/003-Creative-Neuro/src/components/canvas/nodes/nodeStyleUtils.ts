import type {
  ImageCaptionOverflow,
  ImageCaptionPosition,
  NeuroNodeData,
  VerticalAlign,
} from '../../../types/index.ts';

export const FONT_SIZE_MIN = 10;
export const FONT_SIZE_MAX = 72;

export interface ResolvedNodeStyle {
  fontSize: number;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: VerticalAlign;
  opacity: number;
}

export interface NodeStyleDefaults {
  fontSize: number;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign?: VerticalAlign;
}

/**
 * Clamps a numeric font size to the supported 10~72px range.
 */
export function clampFontSize(value: number, fallback = 14): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(value)));
}

/**
 * Maps `verticalAlign` to CSS flexbox alignment (`flex-start` | `center` | `flex-end`).
 */
export function verticalAlignToFlex(
  verticalAlign: VerticalAlign
): 'flex-start' | 'center' | 'flex-end' {
  if (verticalAlign === 'top') return 'flex-start';
  if (verticalAlign === 'bottom') return 'flex-end';
  return 'center';
}

/**
 * Resolves typography and opacity styling from top-level node data or nested `data.style`
 * with consistent defaults across node renderers.
 */
export function resolveNodeStyle(
  data: Partial<NeuroNodeData> | undefined,
  defaults: NodeStyleDefaults
): ResolvedNodeStyle {
  const fontSize = data?.fontSize ?? data?.style?.fontSize ?? defaults.fontSize;
  const textAlign = data?.textAlign ?? data?.style?.textAlign ?? defaults.textAlign;
  const verticalAlign =
    data?.verticalAlign ?? data?.style?.verticalAlign ?? defaults.verticalAlign ?? 'middle';
  const rawOpacity = data?.opacity ?? data?.style?.opacity ?? 1;
  const opacity = Math.min(1, Math.max(0, rawOpacity));
  return { fontSize, textAlign, verticalAlign, opacity };
}

export interface ResolvedImageCaptionConfig {
  caption: string;
  captionPosition: ImageCaptionPosition;
  textAlign: 'left' | 'center' | 'right';
  captionOverflow: ImageCaptionOverflow;
  fontSize: number;
  color: string | undefined;
}

/**
 * Resolves image caption content, placement, alignment, overflow mode, and typography
 * with consistent defaults across ImageNode and SVG/PNG export.
 */
export function resolveImageCaptionConfig(
  data: Partial<NeuroNodeData> | undefined
): ResolvedImageCaptionConfig {
  const style = resolveNodeStyle(data, { fontSize: 12, textAlign: 'center' });
  const caption = typeof data?.caption === 'string' ? data.caption : '';
  const captionPosition: ImageCaptionPosition =
    data?.captionPosition === 'top' ? 'top' : 'bottom';
  const captionOverflow: ImageCaptionOverflow =
    data?.captionOverflow === 'truncate' || data?.captionOverflow === 'visible'
      ? data.captionOverflow
      : 'wrap';
  const color = data?.color ?? data?.style?.color;
  return {
    caption,
    captionPosition,
    textAlign: style.textAlign,
    captionOverflow,
    fontSize: style.fontSize,
    color,
  };
}

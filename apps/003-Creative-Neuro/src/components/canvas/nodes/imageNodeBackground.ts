/**
 * The fill behind an Image node's picture (#285). Ordinary images keep the light/dark backing; an
 * explicit colour wins; `'transparent'` (and AI images generated with a transparent background, when no
 * colour is set) paint nothing, so a transparent PNG really shows what is behind it.
 * Path: src/components/canvas/nodes/imageNodeBackground.ts
 */
export function imageNodeBackground(
  data: { backgroundColor?: string; aiImage?: { transparent?: boolean } },
  isDark: boolean
): string {
  const color = data.backgroundColor;
  if (color === 'transparent') return 'transparent';
  if (color) return color;
  if (data.aiImage?.transparent) return 'transparent';
  return isDark ? 'rgba(15, 23, 42, 0.8)' : 'rgba(255, 255, 255, 0.9)';
}

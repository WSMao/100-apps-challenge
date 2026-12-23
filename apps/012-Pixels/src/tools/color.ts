/** Color formats. A color is kept as `#RRGGBB`. Pure. */
import type { PixelImage } from '../ipc/pixels';
import type { Point } from '../overlay/selection';

export function pixelColor({ data, width }: PixelImage, { x, y }: Point): string {
  const at = (y * width + x) * 4;
  const hex = Array.from(data.subarray(at, at + 3), (c) => c.toString(16).padStart(2, '0'));
  return `#${hex.join('').toUpperCase()}`;
}

export function colorFormats(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return { HEX: hex, RGB: `rgb(${r}, ${g}, ${b})`, HSL: hsl(r / 255, g / 255, b / 255) };
}

function hsl(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  const lightness = max - chroma / 2;
  const saturation = chroma && chroma / (1 - Math.abs(2 * lightness - 1));
  let sixth = 0;
  if (chroma) {
    if (max === r) sixth = (g - b) / chroma;
    else if (max === g) sixth = (b - r) / chroma + 2;
    else sixth = (r - g) / chroma + 4;
  }
  const hue = (Math.round(sixth * 60) + 360) % 360;
  return `hsl(${hue}, ${Math.round(saturation * 100)}%, ${Math.round(lightness * 100)}%)`;
}

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A selection in image pixels; mirrors `PixelRect` in the capture service. */
export interface PixelRect extends Point, Size {}

/** Converts a drag in viewport (CSS) coordinates into image pixels. */
export function toImageRect(from: Point, to: Point, viewport: Size, image: Size): PixelRect {
  const kx = image.width / viewport.width;
  const ky = image.height / viewport.height;
  const left = Math.round(Math.min(from.x, to.x) * kx);
  const top = Math.round(Math.min(from.y, to.y) * ky);
  return {
    x: left,
    y: top,
    width: Math.round(Math.max(from.x, to.x) * kx) - left,
    height: Math.round(Math.max(from.y, to.y) * ky) - top,
  };
}

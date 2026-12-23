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

/** The image pixel under a viewport point. */
export function toImagePoint({ x, y }: Point, viewport: Size, image: Size): Point {
  return {
    x: Math.floor((x * image.width) / viewport.width),
    y: Math.floor((y * image.height) / viewport.height),
  };
}

/** Where an image rectangle shows in the viewport. */
export function toViewportRect(rect: PixelRect, viewport: Size, image: Size): PixelRect {
  const kx = viewport.width / image.width;
  const ky = viewport.height / image.height;
  return { x: rect.x * kx, y: rect.y * ky, width: rect.width * kx, height: rect.height * ky };
}

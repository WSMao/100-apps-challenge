import type { PixelImage } from '../ipc/pixels';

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

/** Keeps a point on the pixel boundaries of an image, `0..size` inclusive. */
export function clampToImage({ x, y }: Point, image: Size): Point {
  return { x: Math.min(Math.max(x, 0), image.width), y: Math.min(Math.max(y, 0), image.height) };
}

/** Converts a viewport (CSS) coordinate into the nearest image pixel boundary. */
export function toImagePoint(at: Point, viewport: Size, image: Size): Point {
  return clampToImage(
    {
      x: Math.round(at.x * (image.width / viewport.width)),
      y: Math.round(at.y * (image.height / viewport.height)),
    },
    image,
  );
}

/** The rectangle between two image points, whichever way round they are. */
export function rectBetween(from: Point, to: Point): PixelRect {
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  };
}

/** Converts a drag in viewport (CSS) coordinates into image pixels. */
export function toImageRect(from: Point, to: Point, viewport: Size, image: Size): PixelRect {
  return rectBetween(toImagePoint(from, viewport, image), toImagePoint(to, viewport, image));
}

/** A copy of the pixels inside `rect`, which must lie within the image. */
export function cropImage(image: PixelImage, { x, y, width, height }: PixelRect): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * image.width + x) * 4;
    data.set(image.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}

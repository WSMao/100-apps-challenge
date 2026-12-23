import type { PixelImage } from '../ipc/pixels';

/** Draws raw pixels onto a canvas at their own resolution. */
export function paint(canvas: HTMLCanvasElement, image: PixelImage) {
  canvas.width = image.width;
  canvas.height = image.height;
  // jsdom has no 2D context, so component tests stop at the canvas size.
  if (typeof ImageData === 'undefined') return;
  canvas.getContext('2d')?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
}

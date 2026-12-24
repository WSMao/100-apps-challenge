import { drawBoard, sizeOf, type AnnotationDocument } from '../annotation/document';
import type { PixelImage } from '../ipc/pixels';

/** Draws raw pixels onto a canvas at their own resolution. */
export function paint(canvas: HTMLCanvasElement, image: PixelImage) {
  canvas.width = image.width;
  canvas.height = image.height;
  // jsdom has no 2D context, so component tests stop at the canvas size.
  if (typeof ImageData === 'undefined') return;
  canvas.getContext('2d')?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
}

/**
 * Draws `document`'s board straight onto `canvas`, sized to it. Nothing is allocated per
 * frame: a drag repaints many times a second, and a full-screen capture is tens of MB.
 */
export function paintBoard(canvas: HTMLCanvasElement, document: AnnotationDocument) {
  const { width, height } = sizeOf(document);
  // Setting the size clears the canvas and its backing store: only when it changes.
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  if (typeof ImageData === 'undefined') return;
  // A redaction reads back the pixels it lies on.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context) drawBoard(context, document);
}

/** How the editor canvas, shown with `object-fit: contain`, relates to image pixels. */
import type { Handle, Point } from '../annotation/document';

export function viewOf(canvas: HTMLCanvasElement) {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / canvas.width, box.height / canvas.height) || 1;
  const left = box.left + (box.width - canvas.width * scale) / 2;
  const top = box.top + (box.height - canvas.height * scale) / 2;
  return {
    scale,
    /** Where an image point is in the window. */
    toScreen: ({ x, y }: Point): Point => ({ x: left + x * scale, y: top + y * scale }),
    toImage: ({ clientX, clientY }: { clientX: number; clientY: number }): Point => ({
      x: (clientX - left) / scale,
      y: (clientY - top) / scale,
    }),
  };
}

/** Draws the grab handles of the selection on screen only; they are never output. */
export function markSelection(canvas: HTMLCanvasElement, handles: readonly Handle[]) {
  // jsdom has no 2D context.
  if (typeof ImageData === 'undefined') return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const { scale } = viewOf(canvas);
  context.fillStyle = '#ffffff';
  context.strokeStyle = '#0090ff';
  context.lineWidth = 2 / scale;
  for (const { at } of handles) {
    context.beginPath();
    context.arc(at.x, at.y, 5 / scale, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
  }
}

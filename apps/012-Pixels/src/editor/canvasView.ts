/** How the editor canvas, shown with `object-fit: contain`, relates to image pixels. */
import type { Handle, Point } from '../annotation/document';

export function viewOf(canvas: HTMLCanvasElement, origin: Point = { x: 0, y: 0 }) {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / canvas.width, box.height / canvas.height) || 1;
  const left = box.left + (box.width - canvas.width * scale) / 2;
  const top = box.top + (box.height - canvas.height * scale) / 2;
  return {
    scale,
    /** Where an image point is in the window. */
    toScreen: ({ x, y }: Point): Point => ({
      x: left + (x - origin.x) * scale,
      y: top + (y - origin.y) * scale,
    }),
    toImage: ({ clientX, clientY }: { clientX: number; clientY: number }): Point => ({
      x: origin.x + (clientX - left) / scale,
      y: origin.y + (clientY - top) / scale,
    }),
  };
}

/**
 * The canvas context for marks shown on screen only, never output, taking image
 * coordinates. `origin` is the image point at the canvas's top left corner.
 */
function overlayOf(canvas: HTMLCanvasElement, origin: Point) {
  // jsdom has no 2D context.
  if (typeof ImageData === 'undefined') return null;
  const context = canvas.getContext('2d');
  if (!context) return null;
  const { scale } = viewOf(canvas);
  context.setTransform(1, 0, 0, 1, -origin.x, -origin.y);
  context.fillStyle = '#ffffff';
  context.strokeStyle = '#0090ff';
  context.lineWidth = 2 / scale;
  return { context, scale };
}

/** Draws the grab handles of the selection. */
export function markSelection(
  canvas: HTMLCanvasElement,
  handles: readonly Handle[],
  origin: Point,
) {
  const overlay = overlayOf(canvas, origin);
  if (!overlay) return;
  const { context, scale } = overlay;
  for (const { at } of handles) {
    context.beginPath();
    context.arc(at.x, at.y, 5 / scale, 0, 2 * Math.PI);
    context.fill();
    context.stroke();
  }
  context.resetTransform();
}

/** Draws the outline of a region being dragged out. */
export function markRegion(canvas: HTMLCanvasElement, from: Point, to: Point, origin: Point) {
  const overlay = overlayOf(canvas, origin);
  if (!overlay) return;
  const { context, scale } = overlay;
  context.setLineDash([6 / scale, 4 / scale]);
  context.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
  context.setLineDash([]);
  context.resetTransform();
}

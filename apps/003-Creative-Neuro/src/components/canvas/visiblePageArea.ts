/**
 * What the user sees of the current Page (#278), for code outside the canvas (the AI chat).
 * Path: src/components/canvas/visiblePageArea.ts
 *
 * The Page canvas registers a reader of its pan, zoom and on-screen size while it is mounted;
 * `getVisiblePageArea` turns that into the visible rectangle in Page coordinates.
 */
import type { VisibleArea } from '../../canvasTools/index.ts';

export interface PageViewportReading {
  /** React Flow's viewport: screen = page * zoom + (x, y). */
  viewport: { x: number; y: number; zoom: number };
  /** On-screen size of the canvas in px. */
  width: number;
  height: number;
}

let reader: (() => PageViewportReading | null) | null = null;

/** Registers the Page canvas; returns the unregister function. */
export function registerPageViewport(read: () => PageViewportReading | null): () => void {
  reader = read;
  return () => {
    if (reader === read) reader = null;
  };
}

/** The visible part of the current Page in Page coordinates; undefined while no canvas is shown. */
export function getVisiblePageArea(): VisibleArea | undefined {
  const reading = reader?.();
  if (!reading || reading.width <= 0 || reading.height <= 0 || reading.viewport.zoom <= 0) return undefined;
  const { viewport, width, height } = reading;
  return {
    x: -viewport.x / viewport.zoom,
    y: -viewport.y / viewport.zoom,
    width: width / viewport.zoom,
    height: height / viewport.zoom,
  };
}

/** Scrolls the Page so `ids` (the last one when several) come into view, keeping the zoom. */
export function revealPageObjects(ids: readonly string[]): void {
  const nodeId = ids.at(-1);
  if (!nodeId || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('creative-neuro:ensure-node-visible', { detail: { nodeId } }));
}

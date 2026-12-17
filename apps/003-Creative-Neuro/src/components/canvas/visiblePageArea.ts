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

/** Screen margin kept around objects scrolled into view, in px. */
const REVEAL_MARGIN = 60;

/**
 * The viewport (same zoom) that shows `box` (Page coordinates) with a margin, scrolling as little
 * as possible; unchanged when it is already in view. Along an axis where the box does not fit at
 * this zoom, its start (left / top) is shown.
 */
export function viewportRevealing(
  reading: PageViewportReading,
  box: { x: number; y: number; width: number; height: number },
  margin = REVEAL_MARGIN
): { x: number; y: number; zoom: number } {
  const { viewport } = reading;
  const axis = (offset: number, start: number, length: number, screen: number): number => {
    const from = start * viewport.zoom + offset;
    const to = (start + length) * viewport.zoom + offset;
    if (to - from > screen - 2 * margin) return from === margin ? offset : offset + margin - from;
    if (from < margin) return offset + margin - from;
    if (to > screen - margin) return offset - (to - (screen - margin));
    return offset;
  };
  return {
    x: axis(viewport.x, box.x, box.width, reading.width),
    y: axis(viewport.y, box.y, box.height, reading.height),
    zoom: viewport.zoom,
  };
}

/** Scrolls the Page so all of `ids` come into view together (see `viewportRevealing`), keeping the zoom. */
export function revealPageObjects(ids: readonly string[]): void {
  if (ids.length === 0 || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('creative-neuro:ensure-node-visible', { detail: { nodeIds: [...ids] } }));
}

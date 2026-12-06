/**
 * Wheel routing for the Mermaid (CodeMirror) editor, ADR-0005.
 * The editor receives horizontal / side wheel input itself so it neither pans / zooms the canvas
 * (side wheel is zoom there) nor triggers the browser back-swipe.
 */
export interface EditorWheelInput {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

export interface EditorWheelRoute {
  /** Pixels to add to the editor's horizontal scroll position. */
  scrollLeftBy: number;
  /** Whether the editor handles the event (preventDefault + stopPropagation). */
  consume: boolean;
}

const LINE_PX = 16;
const PAGE_PX = 100;

export function routeEditorWheel(e: EditorWheelInput): EditorWheelRoute {
  const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? PAGE_PX : 1;
  const dx = e.deltaX * unit;
  const dy = e.deltaY * unit;

  // Modified wheel (cmd / ctrl): a vertical one keeps its native behavior, but a horizontal one
  // (side wheel reported with a modifier) is still a horizontal scroll request.
  if (e.ctrlKey || e.metaKey) {
    if (dx !== 0 && Math.abs(dx) >= Math.abs(dy)) return { scrollLeftBy: dx, consume: true };
    return { scrollLeftBy: 0, consume: false };
  }

  if (e.shiftKey && dx === 0 && dy !== 0) return { scrollLeftBy: dy, consume: true };
  if (dx !== 0 && Math.abs(dx) >= Math.abs(dy)) return { scrollLeftBy: dx, consume: true };
  return { scrollLeftBy: 0, consume: false };
}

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

export function routeEditorWheel(e: EditorWheelInput): EditorWheelRoute {
  // Modified wheel (cmd / ctrl) keeps its existing native behavior inside the editor.
  if (e.ctrlKey || e.metaKey) return { scrollLeftBy: 0, consume: false };

  const unit = e.deltaMode === 1 ? LINE_PX : 1;
  const dx = e.deltaX * unit;
  const dy = e.deltaY * unit;

  if (e.shiftKey && dx === 0 && dy !== 0) return { scrollLeftBy: dy, consume: true };
  if (dx !== 0 && Math.abs(dx) >= Math.abs(dy)) return { scrollLeftBy: dx, consume: true };
  return { scrollLeftBy: 0, consume: false };
}

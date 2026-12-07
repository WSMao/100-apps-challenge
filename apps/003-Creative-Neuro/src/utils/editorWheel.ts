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
  /** Editor has horizontal overflow (scrollWidth > clientWidth). Optional: omitted means unknown. */
  canScrollX?: boolean;
  /** Editor has vertical overflow (scrollHeight > clientHeight). Optional: omitted means unknown. */
  canScrollY?: boolean;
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
    // Side wheels mapped to "zoom" by vendor drivers (Logitech Options+) arrive as ctrl + a pure vertical
    // wheel (deltaX 0, fractional deltaY). Inside the editor that is a horizontal scroll request (#85).
    if (e.ctrlKey && !e.metaKey && dx === 0 && dy !== 0) return { scrollLeftBy: -dy, consume: true };
    return { scrollLeftBy: 0, consume: false };
  }

  // Shift turns whichever axis carries the gesture into a horizontal scroll (some devices report both).
  if (e.shiftKey && (dx !== 0 || dy !== 0)) {
    return { scrollLeftBy: Math.abs(dy) > Math.abs(dx) ? dy : dx, consume: true };
  }
  // Tolerant side-wheel detection: some devices attach a sizeable deltaY to a side-wheel notch, so
  // deltaX only has to reach half of deltaY. Vertical-dominant gestures with incidental deltaX are kept.
  if (dx !== 0 && Math.abs(dx) >= Math.abs(dy) * 0.5) return { scrollLeftBy: dx, consume: true };
  // A plain vertical wheel over an editor that can only scroll sideways would do nothing: use it
  // horizontally. Never taken while the editor can scroll vertically (that stays native).
  if (dx === 0 && dy !== 0 && e.canScrollX === true && e.canScrollY === false) {
    return { scrollLeftBy: dy, consume: true };
  }
  return { scrollLeftBy: 0, consume: false };
}

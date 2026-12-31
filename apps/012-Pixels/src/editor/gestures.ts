/** The geometry behind modifier keys and edge dragging in the editor. Pure functions. */
import type { Box, Point } from '../annotation/document';

/** `to` turned about `from` onto the nearest multiple of `degrees`. */
export function snapAngle(from: Point, to: Point, degrees = 15): Point {
  const step = (degrees * Math.PI) / 180;
  const heading = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
  const reach = Math.hypot(to.x - from.x, to.y - from.y);
  return { x: from.x + reach * Math.cos(heading), y: from.y + reach * Math.sin(heading) };
}

/** The corner opposite `from` of the square whose side is the longer of the drag's two. */
export function square(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: from.x + Math.sign(dx || 1) * side, y: from.y + Math.sign(dy || 1) * side };
}

/** A movement kept to the axis it mostly goes along. */
export function lockAxis(dx: number, dy: number) {
  return Math.abs(dx) >= Math.abs(dy) ? { dx, dy: 0 } : { dx: 0, dy };
}

/** The edges of a frame: one for a side, two for a corner. */
export type Edges = Partial<Record<keyof Box, true>>;

/** The edges of `frame` within `reach` of `point`, which must be inside it; `null` if none. */
export function edgesAt(frame: Box, point: Point, reach: number): Edges | null {
  const inside =
    point.x >= frame.left - reach &&
    point.x <= frame.right + reach &&
    point.y >= frame.top - reach &&
    point.y <= frame.bottom + reach;
  if (!inside) return null;
  const edges: Edges = {};
  if (Math.abs(point.x - frame.left) <= reach) edges.left = true;
  else if (Math.abs(point.x - frame.right) <= reach) edges.right = true;
  if (Math.abs(point.y - frame.top) <= reach) edges.top = true;
  else if (Math.abs(point.y - frame.bottom) <= reach) edges.bottom = true;
  return Object.keys(edges).length > 0 ? edges : null;
}

/** The crop corners with the dragged `edges` of `frame` moved to `to`. */
export function cropByEdges(frame: Box, edges: Edges, to: Point) {
  return {
    from: { x: edges.left ? to.x : frame.left, y: edges.top ? to.y : frame.top },
    to: { x: edges.right ? to.x : frame.right, y: edges.bottom ? to.y : frame.bottom },
  };
}

/** The resize cursor for dragging `edges`. */
export function cursorFor(edges: Edges): string {
  const horizontal = edges.left || edges.right;
  const vertical = edges.top || edges.bottom;
  if (horizontal && vertical) {
    return (edges.left && edges.top) || (edges.right && edges.bottom) ? 'nwse-resize' : 'nesw-resize';
  }
  return horizontal ? 'ew-resize' : 'ns-resize';
}

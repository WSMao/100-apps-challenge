/**
 * Creative-Neuro Shared Interaction Layer: Connector connect-time live preview
 * Path: src/engine/interaction/connectPreview.ts
 *
 * While a Connector is dragged out of an object's `+` handle the preview is drawn with the SAME
 * routing geometry the finished Connector will use (Step / Line / Curve), leaving from the dragged
 * side and snapping to the nearest side of an object under the cursor. Zero DOM.
 */

import type { EdgeRoutingType, NeuroNode, Point } from '../../types/index.ts';
import { buildMindMapEdgePath } from '../mindmap/mindmapDocumentEngine.ts';
import type { PlacementDirection } from '../placement/smartPlacement.ts';

export const OPPOSITE_SIDE: Record<PlacementDirection, PlacementDirection> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

/** Midpoint of one side of a node (absolute geometry). */
export function sidePoint(node: NeuroNode, side: PlacementDirection): Point {
  const w = node.width ?? 160;
  const h = node.height ?? 60;
  return side === 'top'
    ? { x: node.position.x + w / 2, y: node.position.y }
    : side === 'bottom'
    ? { x: node.position.x + w / 2, y: node.position.y + h }
    : side === 'left'
    ? { x: node.position.x, y: node.position.y + h / 2 }
    : { x: node.position.x + w, y: node.position.y + h / 2 };
}

/** The side of `target` closest to `point` (where a dropped Connector attaches). */
export function nearestSide(target: NeuroNode, point: Point): PlacementDirection {
  const w = target.width ?? 160;
  const h = target.height ?? 60;
  const dTop = Math.abs(point.y - target.position.y);
  const dBottom = Math.abs(point.y - (target.position.y + h));
  const dLeft = Math.abs(point.x - target.position.x);
  const dRight = Math.abs(point.x - (target.position.x + w));
  const nearest = Math.min(dTop, dBottom, dLeft, dRight);
  return nearest === dTop ? 'top' : nearest === dBottom ? 'bottom' : nearest === dLeft ? 'left' : 'right';
}

export interface ConnectPreviewInput {
  /** The object the Connector leaves from (absolute geometry). */
  source: NeuroNode;
  direction: PlacementDirection;
  cursor: Point;
  routingType: EdgeRoutingType;
  /** All visible objects (absolute geometry), used as routing obstacles. */
  nodes: NeuroNode[];
  /** Object under the cursor, if any (absolute geometry). */
  target?: NeuroNode | null;
}

export interface ConnectPreview {
  pathD: string;
  from: Point;
  to: Point;
  targetId: string | null;
  targetHandle: PlacementDirection | null;
}

export function computeConnectPreview(input: ConnectPreviewInput): ConnectPreview {
  const { source, direction, cursor, routingType, nodes, target } = input;
  const from = sidePoint(source, direction);
  const snapped = target && target.id !== source.id ? target : null;

  if (snapped) {
    const targetHandle = nearestSide(snapped, cursor);
    const geom = buildMindMapEdgePath(
      source,
      snapped,
      routingType,
      { isBranch: false, sourceHandle: direction, targetHandle, strokeWidth: 2 },
      nodes
    );
    return {
      pathD: geom.pathD,
      from,
      to: sidePoint(snapped, targetHandle),
      targetId: snapped.id,
      targetHandle,
    };
  }

  // Free end: a zero-size ghost object at the cursor whose facing side is the end point
  const ghost = {
    id: '__connect-preview-ghost__',
    type: 'shape',
    position: { x: cursor.x, y: cursor.y },
    width: 0,
    height: 0,
    data: {},
  } as unknown as NeuroNode;
  const geom = buildMindMapEdgePath(
    source,
    ghost,
    routingType,
    {
      isBranch: false,
      sourceHandle: direction,
      targetHandle: OPPOSITE_SIDE[direction],
      strokeWidth: 2,
    },
    nodes
  );
  return { pathD: geom.pathD, from, to: cursor, targetId: null, targetHandle: null };
}

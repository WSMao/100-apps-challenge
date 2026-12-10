/**
 * Creative-Neuro Shared Interaction Layer: pure geometry
 * Path: src/engine/interaction/interactionGeometry.ts
 *
 * Directional selection, marquee (box) selection and spawn planning that behave identically
 * on Page and in a Diagram scope.
 */

import { defaultLabels } from '../defaultLabels.ts';
import type {
  EdgeRoutingType,
  NeuroEdge,
  NeuroNode,
  NeuroNodeData,
  Point,
} from '../../types/index.ts';
import {
  findCollisionFreePosition,
  findSiblingPosition,
  type PlacementDirection,
} from '../placement/smartPlacement.ts';
import type { ArrowKey } from './interactionLayer.ts';

/** Closest node in the arrow direction (Page OP-08 reference behavior). */
export function findDirectionalNeighbor(
  nodes: NeuroNode[],
  currentId: string,
  key: ArrowKey
): string | null {
  const current = nodes.find((n) => n.id === currentId);
  if (!current) return null;
  const cX = current.position.x + (current.width || 160) / 2;
  const cY = current.position.y + (current.height || 60) / 2;

  let best: string | null = null;
  let bestScore = Infinity;
  for (const node of nodes) {
    if (node.id === currentId) continue;
    const dx = node.position.x + (node.width || 160) / 2 - cX;
    const dy = node.position.y + (node.height || 60) / 2 - cY;
    let score = Infinity;
    if (key === 'ArrowUp' && dy < -5 && Math.abs(dx) <= Math.abs(dy) * 1.2) {
      score = Math.abs(dy) + Math.abs(dx) * 1.8;
    } else if (key === 'ArrowDown' && dy > 5 && Math.abs(dx) <= Math.abs(dy) * 1.2) {
      score = Math.abs(dy) + Math.abs(dx) * 1.8;
    } else if (key === 'ArrowLeft' && dx < -5 && Math.abs(dy) <= Math.abs(dx) * 1.2) {
      score = Math.abs(dx) + Math.abs(dy) * 1.8;
    } else if (key === 'ArrowRight' && dx > 5 && Math.abs(dy) <= Math.abs(dx) * 1.2) {
      score = Math.abs(dx) + Math.abs(dy) * 1.8;
    }
    if (score < bestScore) {
      bestScore = score;
      best = node.id;
    }
  }
  return best;
}

export interface MarqueeRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function normalizeMarqueeRect(a: Point, b: Point): MarqueeRect {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

function isFullyInside(n: NeuroNode, r: MarqueeRect): boolean {
  const w = n.width ?? n.measured?.width ?? 160;
  const h = n.height ?? n.measured?.height ?? 60;
  return (
    n.position.x >= r.minX &&
    n.position.y >= r.minY &&
    n.position.x + w <= r.maxX &&
    n.position.y + h <= r.maxY
  );
}

/**
 * Page rule: only FULLY enclosed objects are selected; a Connector is selected when both of its
 * endpoints are enclosed. Logical Group members are selected together.
 */
export function selectInMarquee(
  nodes: NeuroNode[],
  edges: NeuroEdge[],
  rect: MarqueeRect
): { nodeIds: string[]; edgeIds: string[] } {
  const hit = new Set(nodes.filter((n) => isFullyInside(n, rect)).map((n) => n.id));
  const groupIds = new Set<string>();
  for (const n of nodes) {
    if (hit.has(n.id)) {
      const gid = n.groupId || n.data?.groupId;
      if (gid) groupIds.add(gid);
    }
  }
  if (groupIds.size > 0) {
    for (const n of nodes) {
      const gid = n.groupId || n.data?.groupId;
      if (gid && groupIds.has(gid)) hit.add(n.id);
    }
  }
  const edgeIds = edges
    .filter((e) => hit.has(e.source) && hit.has(e.target))
    .map((e) => e.id);
  return { nodeIds: Array.from(hit), edgeIds };
}

export interface SpawnPlan {
  node: {
    type: 'shape';
    position: Point;
    width: number;
    height: number;
    parentId?: string;
    extent?: 'parent';
    locked: boolean;
    data: Partial<NeuroNodeData>;
  };
  edge: {
    source: string;
    target: string;
    sourceHandle: string;
    targetHandle: string;
    type?: NeuroEdge['type'];
    data?: { color?: string; strokeWidth?: number };
  };
  /** Direction that becomes the scope's `lastDirection` after spawning, when it changes. */
  nextLastDirection?: PlacementDirection;
}

export interface SpawnContext {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  lastDirection: PlacementDirection;
  defaultRouting: EdgeRoutingType;
}

const HANDLE_PAIRS: Record<
  PlacementDirection,
  { sourceHandle: string; targetHandle: string; labelPrefix: string }
> = {
  top: { sourceHandle: 'top', targetHandle: 'bottom', labelPrefix: 'Up' },
  bottom: { sourceHandle: 'bottom', targetHandle: 'top', labelPrefix: 'Down' },
  left: { sourceHandle: 'left', targetHandle: 'right', labelPrefix: 'Left' },
  right: { sourceHandle: 'right', targetHandle: 'left', labelPrefix: 'Right' },
};

function inheritedStyle(target: NeuroNode): Partial<NeuroNodeData> {
  return {
    shapeType: target.data.shapeType || 'rounded',
    locked: false,
    backgroundColor: target.data.backgroundColor,
    borderColor: target.data.borderColor,
    borderWidth: target.data.borderWidth,
    color: target.data.color,
  };
}

function baseNode(
  target: NeuroNode,
  position: Point,
  data: Partial<NeuroNodeData>
): SpawnPlan['node'] {
  return {
    type: 'shape',
    position,
    width: target.width ?? 160,
    height: target.height ?? 60,
    parentId: target.parentId,
    extent: target.extent,
    locked: false,
    data,
  };
}

export function planChildSpawn(
  target: NeuroNode,
  ctx: SpawnContext,
  label = defaultLabels().childNode
): SpawnPlan {
  const direction = ctx.lastDirection || 'right';
  const position = findCollisionFreePosition(target, direction, ctx.nodes);
  const { sourceHandle, targetHandle } = HANDLE_PAIRS[direction];
  const incoming = ctx.edges.find((e) => e.target === target.id);
  return {
    node: baseNode(target, position, { label, ...inheritedStyle(target) }),
    edge: {
      source: target.id,
      target: '',
      sourceHandle,
      targetHandle,
      type: incoming?.type || ctx.defaultRouting || 'smoothstep',
      data: { color: incoming?.data?.color, strokeWidth: incoming?.data?.strokeWidth },
    },
  };
}

export function planSiblingSpawn(
  target: NeuroNode,
  ctx: SpawnContext,
  label = defaultLabels().siblingNode
): SpawnPlan {
  const parentEdge = ctx.edges.find((e) => e.target === target.id);
  const parent = parentEdge ? ctx.nodes.find((n) => n.id === parentEdge.source) : undefined;
  if (!parent || !parentEdge) {
    return planChildSpawn(target, ctx, defaultLabels().mainTopic);
  }

  let branchDir: PlacementDirection = ctx.lastDirection || 'right';
  if (
    parentEdge.sourceHandle &&
    ['left', 'right', 'top', 'bottom'].includes(parentEdge.sourceHandle)
  ) {
    branchDir = parentEdge.sourceHandle as PlacementDirection;
  } else {
    const dx = target.position.x - parent.position.x;
    const dy = target.position.y - parent.position.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      branchDir =
        Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'top' : 'bottom';
    }
  }

  const position = findSiblingPosition(target, branchDir, ctx.nodes);
  const sourceHandle = parentEdge.sourceHandle || branchDir;
  const targetHandle =
    parentEdge.targetHandle ||
    (branchDir === 'left'
      ? 'right'
      : branchDir === 'top'
      ? 'bottom'
      : branchDir === 'bottom'
      ? 'top'
      : 'left');
  return {
    node: baseNode(target, position, { label, ...inheritedStyle(target) }),
    edge: {
      source: parent.id,
      target: '',
      sourceHandle,
      targetHandle,
      type:
        parentEdge.type ||
        (parentEdge.data?.routingType as EdgeRoutingType) ||
        'smoothstep',
      data: { color: parentEdge.data?.color, strokeWidth: parentEdge.data?.strokeWidth },
    },
    nextLastDirection: branchDir,
  };
}

export function planDirectionalSpawn(
  target: NeuroNode,
  direction: PlacementDirection,
  ctx: SpawnContext
): SpawnPlan {
  const position = findCollisionFreePosition(target, direction, ctx.nodes);
  const { sourceHandle, targetHandle, labelPrefix } = HANDLE_PAIRS[direction];
  return {
    node: baseNode(target, position, {
      label: `${labelPrefix} Node`,
      shapeType: target.data.shapeType || 'rounded',
      locked: false,
    }),
    edge: { source: target.id, target: '', sourceHandle, targetHandle },
    nextLastDirection: direction,
  };
}

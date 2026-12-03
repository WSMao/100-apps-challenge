/**
 * Creative-Neuro Algorithmic Subsystem - Graph Geometry & Edge Routing Engine
 * Path: src/engine/geometry/graphRoutingEngine.ts
 *
 * Deep module encapsulating:
 * 1. 2D Vector Cross-Products & Segment Intersection
 * 2. Marquee Box Selection Intersections (Point-in-Rect, Segment-in-Rect)
 * 3. Line Jump Arc Geometry (deterministic priority, multi-crossing t-sorting & suppression)
 * 4. Smart Edge Label Positioning avoiding node and label collisions
 */

import type {
  Point,
  NeuroNode,
  NeuroEdge,
  EdgeRoutingType,
  PerimeterAnchor,
  ConnectorGeometry,
  ConnectorLabelPlacement,
} from '../../types/index.ts';
import { crossProduct2D } from './lineIntersection.ts';

export interface BoundingRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ObstacleRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface JumpArcData {
  t: number;
  crossingPoint: Point;
  startPoint: Point;
  endPoint: Point;
  radius: number;
}

export interface LeafRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Checks if a point lies within a bounding rectangle.
 */
export function isPointInRect(pt: Point, rect: BoundingRect): boolean {
  return (
    pt.x >= rect.minX &&
    pt.x <= rect.maxX &&
    pt.y >= rect.minY &&
    pt.y <= rect.maxY
  );
}

/**
 * Determines whether two 2D line segments cross each other.
 */
export function lineSegmentsCross(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point
): boolean {
  const d1 = (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
  const d2 = (b2.x - b1.x) * (a2.y - b1.y) - (b2.y - b1.y) * (a2.x - b1.x);
  const d3 = (a2.x - a1.x) * (b1.y - a1.y) - (a2.y - a1.y) * (b1.x - a1.x);
  const d4 = (a2.x - a1.x) * (b2.y - a1.y) - (a2.y - a1.y) * (b2.x - a1.x);

  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

/**
 * Determines if a line segment crosses or is contained by a bounding rectangle.
 */
export function isSegmentIntersectingRect(
  p1: Point,
  p2: Point,
  rect: BoundingRect
): boolean {
  if (isPointInRect(p1, rect) || isPointInRect(p2, rect)) return true;
  if (Math.max(p1.x, p2.x) < rect.minX || Math.min(p1.x, p2.x) > rect.maxX)
    return false;
  if (Math.max(p1.y, p2.y) < rect.minY || Math.min(p1.y, p2.y) > rect.maxY)
    return false;

  const rTL = { x: rect.minX, y: rect.minY };
  const rTR = { x: rect.maxX, y: rect.minY };
  const rBR = { x: rect.maxX, y: rect.maxY };
  const rBL = { x: rect.minX, y: rect.maxY };

  return (
    lineSegmentsCross(p1, p2, rTL, rTR) ||
    lineSegmentsCross(p1, p2, rTR, rBR) ||
    lineSegmentsCross(p1, p2, rBR, rBL) ||
    lineSegmentsCross(p1, p2, rBL, rTL)
  );
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0.5;
  return Math.max(0, Math.min(1, v));
}

/**
 * Resolves an arbitrary perimeter anchor ({ side, offset }) on a node rectangle to flow coordinates.
 */
export function resolvePerimeterAnchorPoint(
  nodeRect: { x: number; y: number; width: number; height: number },
  anchor: PerimeterAnchor
): Point {
  const t = clamp01(anchor.offset);
  switch (anchor.side) {
    case 'top':
      return { x: nodeRect.x + nodeRect.width * t, y: nodeRect.y };
    case 'bottom':
      return { x: nodeRect.x + nodeRect.width * t, y: nodeRect.y + nodeRect.height };
    case 'left':
      return { x: nodeRect.x, y: nodeRect.y + nodeRect.height * t };
    case 'right':
      return { x: nodeRect.x + nodeRect.width, y: nodeRect.y + nodeRect.height * t };
  }
}

/**
 * Projects any flow-space point onto the nearest point along a node's 4 perimeter edges.
 * Optionally snaps `offset` to 0.5 when within `snapThreshold` of the side center.
 */
export function projectPointToNodePerimeter(
  point: Point,
  nodeRect: { x: number; y: number; width: number; height: number },
  snapThreshold = 0.04
): PerimeterAnchor & { point: Point } {
  const w = Math.max(1, nodeRect.width);
  const h = Math.max(1, nodeRect.height);
  const { x, y } = nodeRect;

  const candidates: Array<{ side: HandleSide; offset: number; pt: Point; distSq: number }> = [
    (() => {
      const offset = clamp01((point.x - x) / w);
      const pt = { x: x + w * offset, y };
      return { side: 'top' as const, offset, pt, distSq: (point.x - pt.x) ** 2 + (point.y - pt.y) ** 2 };
    })(),
    (() => {
      const offset = clamp01((point.x - x) / w);
      const pt = { x: x + w * offset, y: y + h };
      return { side: 'bottom' as const, offset, pt, distSq: (point.x - pt.x) ** 2 + (point.y - pt.y) ** 2 };
    })(),
    (() => {
      const offset = clamp01((point.y - y) / h);
      const pt = { x, y: y + h * offset };
      return { side: 'left' as const, offset, pt, distSq: (point.x - pt.x) ** 2 + (point.y - pt.y) ** 2 };
    })(),
    (() => {
      const offset = clamp01((point.y - y) / h);
      const pt = { x: x + w, y: y + h * offset };
      return { side: 'right' as const, offset, pt, distSq: (point.x - pt.x) ** 2 + (point.y - pt.y) ** 2 };
    })(),
  ];

  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].distSq < best.distSq) {
      best = candidates[i];
    }
  }

  let finalOffset = best.offset;
  if (snapThreshold > 0 && Math.abs(finalOffset - 0.5) <= snapThreshold) {
    finalOffset = 0.5;
  }

  const finalAnchor: PerimeterAnchor = { side: best.side, offset: finalOffset };
  return {
    ...finalAnchor,
    point: resolvePerimeterAnchorPoint({ x, y, width: w, height: h }, finalAnchor),
  };
}

/**
 * Calculates endpoint coordinates on a node given its handle ID, default orientation, or custom perimeter anchor.
 */
export function getNodeEndpoint(
  node: { position: Point; width?: number; height?: number },
  handleId?: string | null,
  isSource = false,
  anchor?: PerimeterAnchor
): Point {
  const x = node.position.x;
  const y = node.position.y;
  const w = node.width ?? 160;
  const h = node.height ?? 60;
  if (anchor) {
    return resolvePerimeterAnchorPoint({ x, y, width: w, height: h }, anchor);
  }
  const side = handleId
    ? handleId.replace('-plus', '')
    : isSource
    ? 'bottom'
    : 'top';

  switch (side) {
    case 'top':
      return { x: x + w / 2, y };
    case 'bottom':
      return { x: x + w / 2, y: y + h };
    case 'left':
      return { x, y: y + h / 2 };
    case 'right':
      return { x: x + w, y: y + h / 2 };
    default:
      return { x: x + w / 2, y: y + h / 2 };
  }
}

/**
 * Checks if an edge (straight, stepped, or curved) intersects a marquee selection box.
 */
export function isEdgeInSelectionRect(
  edge: {
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  },
  nodeMap: Map<string, NeuroNode>,
  rect: BoundingRect
): boolean {
  const src = nodeMap.get(edge.source);
  const tgt = nodeMap.get(edge.target);
  if (!src || !tgt) return false;

  const p1 = getNodeEndpoint(src, edge.sourceHandle, true);
  const p2 = getNodeEndpoint(tgt, edge.targetHandle, false);

  const midX = (p1.x + p2.x) / 2;
  const pMid1 = { x: midX, y: p1.y };
  const pMid2 = { x: midX, y: p2.y };

  return (
    isSegmentIntersectingRect(p1, p2, rect) ||
    isSegmentIntersectingRect(p1, pMid1, rect) ||
    isSegmentIntersectingRect(pMid1, pMid2, rect) ||
    isSegmentIntersectingRect(pMid2, p2, rect)
  );
}

/**
 * Finds all edges intersecting a selection rectangle.
 */
export function findEdgesInSelectionRect(
  edges: Iterable<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>,
  nodeMap: Map<string, NeuroNode>,
  rect: BoundingRect
): string[] {
  const results: string[] = [];
  for (const edge of edges) {
    if (isEdgeInSelectionRect(edge, nodeMap, rect)) {
      results.push(edge.id);
    }
  }
  return results;
}

/**
 * Computes deterministic line jump arcs along segment p1 -> p2 crossing other edges.
 */
export function computeJumpArcsForEdge(
  edgeId: string,
  p1: Point,
  p2: Point,
  allEdges: Iterable<any>,
  getHandlePoint: (
    nodeId: string,
    handleId?: string | null,
    defaultSide?: 'top' | 'right' | 'bottom' | 'left'
  ) => Point | null,
  jumpRadius = 6
): JumpArcData[] {
  const u = { x: p2.x - p1.x, y: p2.y - p1.y };
  const uLen = Math.hypot(u.x, u.y);

  if (uLen < jumpRadius * 2.5) {
    return [];
  }

  const normU = { x: u.x / uLen, y: u.y / uLen };
  const minT = Math.max(0.05, (jumpRadius + 2) / uLen);
  const maxT = 1 - minT;

  const jumps: JumpArcData[] = [];

  for (const other of allEdges) {
    if (other.id === edgeId) continue;

    const q1: Point | null =
      typeof other.sourceX === 'number' && typeof other.sourceY === 'number'
        ? { x: other.sourceX, y: other.sourceY }
        : getHandlePoint(other.source, other.sourceHandle, 'bottom');

    const q2: Point | null =
      typeof other.targetX === 'number' && typeof other.targetY === 'number'
        ? { x: other.targetX, y: other.targetY }
        : getHandlePoint(other.target, other.targetHandle, 'top');

    if (!q1 || !q2) continue;

    const v = { x: q2.x - q1.x, y: q2.y - q1.y };
    const vLen = Math.hypot(v.x, v.y);
    if (vLen < 1e-4) continue;

    const D = crossProduct2D(u, v);
    if (Math.abs(D) < 1e-6) continue; // Parallel or collinear

    const w = { x: q1.x - p1.x, y: q1.y - p1.y };
    const t = crossProduct2D(w, v) / D;
    const s = crossProduct2D(w, u) / D;

    const minS = Math.max(0.05, (jumpRadius + 2) / vLen);
    const maxS = 1 - minS;

    if (t >= minT && t <= maxT && s >= minS && s <= maxS) {
      // Deterministic priority: horizontal jumps over vertical, then lexicographical edge ID
      const s1IsHorizontal = Math.abs(u.y) < 1e-3;
      const s2IsVertical = Math.abs(v.x) < 1e-3;

      let s1ShouldJump = false;
      if (s1IsHorizontal && s2IsVertical) {
        s1ShouldJump = true;
      } else if (Math.abs(u.x) < 1e-3 && Math.abs(v.y) < 1e-3) {
        s1ShouldJump = false;
      } else {
        s1ShouldJump = edgeId < other.id;
      }

      if (s1ShouldJump) {
        const crossing: Point = {
          x: p1.x + t * u.x,
          y: p1.y + t * u.y,
        };

        const arcStart: Point = {
          x: crossing.x - normU.x * jumpRadius,
          y: crossing.y - normU.y * jumpRadius,
        };
        const arcEnd: Point = {
          x: crossing.x + normU.x * jumpRadius,
          y: crossing.y + normU.y * jumpRadius,
        };

        jumps.push({
          t,
          crossingPoint: crossing,
          startPoint: arcStart,
          endPoint: arcEnd,
          radius: jumpRadius,
        });
      }
    }
  }

  // Sort jumps along segment direction (t ascending)
  jumps.sort((a, b) => a.t - b.t);

  // Suppress overlapping arcs closer than 2.2 * radius
  const filteredJumps: JumpArcData[] = [];
  let lastT = 0;
  for (let i = 0; i < jumps.length; i++) {
    const jump = jumps[i];
    if (i > 0 && (jump.t - lastT) * uLen < jumpRadius * 2.2) {
      continue;
    }
    lastT = jump.t;
    filteredJumps.push(jump);
  }

  return filteredJumps;
}

/**
 * Builds SVG path string with semicircular arcs for jumps.
 */
export function buildJumpSvgPath(
  p1: Point,
  p2: Point,
  jumps: JumpArcData[]
): string {
  if (jumps.length === 0) {
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  let pathD = `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  for (const jump of jumps) {
    pathD += ` L ${jump.startPoint.x.toFixed(2)} ${jump.startPoint.y.toFixed(2)}`;
    pathD += ` A ${jump.radius} ${jump.radius} 0 0 1 ${jump.endPoint.x.toFixed(2)} ${jump.endPoint.y.toFixed(2)}`;
  }
  pathD += ` L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  return pathD;
}

/**
 * Computes an optimal collision-free label position along an edge.
 */
export function computeSmartLabelPosition(params: {
  p1: Point;
  p2: Point;
  edgeId: string;
  allEdges: Iterable<any>;
  leafRects: LeafRect[];
  getHandlePoint: (
    nodeId: string,
    handleId?: string | null,
    defaultSide?: 'top' | 'right' | 'bottom' | 'left'
  ) => Point | null;
}): Point {
  const { p1, p2, edgeId, allEdges, leafRects, getHandlePoint } = params;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const uLen = Math.hypot(dx, dy);

  if (uLen <= 20) {
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  }

  const absDy = Math.abs(dy);
  const preferredTs =
    absDy > 250
      ? [
          Math.min(0.42, 88 / absDy),
          1 - Math.min(0.42, 88 / absDy),
          Math.min(0.45, 118 / absDy),
          1 - Math.min(0.45, 118 / absDy),
          0.5,
          0.32,
          0.68,
        ]
      : absDy < 40
      ? [0.5, 0.42, 0.58]
      : [0.5, 0.34, 0.66, 0.25, 0.75, 0.42, 0.58];

  const labelW = 205;
  const labelH = 40;

  const placedLabels: LeafRect[] = [];
  for (const other of allEdges) {
    if (other.id === edgeId) break;
    const itemData = other.data as NeuroEdge['data'] | undefined;
    const hasLabel = Boolean(other.label || itemData?.label);
    if (!hasLabel) continue;

    const q1 =
      typeof other.sourceX === 'number' && typeof other.sourceY === 'number'
        ? { x: other.sourceX, y: other.sourceY }
        : getHandlePoint(other.source, other.sourceHandle, 'bottom');
    const q2 =
      typeof other.targetX === 'number' && typeof other.targetY === 'number'
        ? { x: other.targetX, y: other.targetY }
        : getHandlePoint(other.target, other.targetHandle, 'top');

    if (q1 && q2) {
      placedLabels.push({
        x: (q1.x + q2.x) / 2,
        y: (q1.y + q2.y) / 2,
        w: labelW,
        h: labelH,
      });
    }
  }

  let bestPt = { x: p1.x + 0.5 * dx, y: p1.y + 0.5 * dy };
  let bestPenalty = Infinity;

  for (const tCand of preferredTs) {
    for (const yShift of [0, -28, 28]) {
      const cx = p1.x + tCand * dx;
      const cy = p1.y + tCand * dy + (absDy >= 40 ? yShift : 0);

      let penalty = 0;
      for (const nr of leafRects) {
        const nCx = nr.x + nr.w / 2;
        const nCy = nr.y + nr.h / 2;
        if (
          Math.abs(cx - nCx) < (nr.w + labelW) / 2 - 8 &&
          Math.abs(cy - nCy) < (nr.h + labelH) / 2 - 4
        ) {
          penalty += 1000;
        }
      }

      for (const pl of placedLabels) {
        if (
          Math.abs(cx - pl.x) < (pl.w + labelW) / 2 + 6 &&
          Math.abs(cy - pl.y) < (pl.h + labelH) / 2 + 4
        ) {
          penalty += 500;
        }
      }

      if (penalty === 0) {
        return { x: cx, y: cy };
      }
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestPt = { x: cx, y: cy };
      }
    }
  }

  return bestPt;
}

export type HandleSide = 'top' | 'right' | 'bottom' | 'left';

export function getBezierControlOffset(p1: Point, p2: Point, side: HandleSide): Point {
  const dx = Math.abs(p2.x - p1.x);
  const dy = Math.abs(p2.y - p1.y);
  const offset = Math.max(25, Math.min(180, (dx + dy) * 0.35));
  switch (side) {
    case 'top':
      return { x: p1.x, y: p1.y - offset };
    case 'bottom':
      return { x: p1.x, y: p1.y + offset };
    case 'left':
      return { x: p1.x - offset, y: p1.y };
    case 'right':
      return { x: p1.x + offset, y: p1.y };
  }
}

function sampleCubicBezier(
  p1: Point,
  c1: Point,
  c2: Point,
  p2: Point,
  bezierSteps = 24
): Point[] {
  const points: Point[] = [];
  const steps = Math.max(8, bezierSteps);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    points.push({
      x: mt2 * mt * p1.x + 3 * mt2 * t * c1.x + 3 * mt * t2 * c2.x + t2 * t * p2.x,
      y: mt2 * mt * p1.y + 3 * mt2 * t * c1.y + 3 * mt * t2 * c2.y + t2 * t * p2.y,
    });
  }
  return points;
}

/**
 * Builds an SVG path string for an orthogonal polyline with rounded corners.
 */
export function buildRoundedOrthogonalPath(
  points: Point[],
  borderRadius = 4
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2 || borderRadius <= 0) {
    return points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1e-3 || len2 < 1e-3) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const r = Math.min(borderRadius, len1 / 2, len2 / 2);
    const inX = curr.x - (v1x / len1) * r;
    const inY = curr.y - (v1y / len1) * r;
    const outX = curr.x + (v2x / len2) * r;
    const outY = curr.y + (v2y / len2) * r;

    d += ` L ${inX} ${inY} Q ${curr.x} ${curr.y} ${outX} ${outY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export interface ConnectorGeometryPathResult {
  /** Custom SVG path string when user geometry overrides the default, or null to use React Flow default. */
  path: string | null;
  /** Sampled polyline points (used for line-jump calculation, SVG export, and hit testing). */
  polyline: Point[];
  /** Resolved cubic bezier control points when routingType === 'bezier'. */
  controlPoints?: { c1: Point; c2: Point };
}

/**
 * Computes custom SVG path (if customized) and sampled polyline for straight, smoothstep, and bezier connectors.
 */
function sideOutwardNormal(side: HandleSide): Point {
  switch (side) {
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
  }
}

function isStepPointsCompatible(
  stepPoints: Point[],
  p1: Point,
  p2: Point,
  sourceSide: HandleSide,
  targetSide: HandleSide
): boolean {
  if (stepPoints.length < 2) return false;
  const srcVert = sourceSide === 'top' || sourceSide === 'bottom';
  const tgtVert = targetSide === 'top' || targetSide === 'bottom';
  const first = stepPoints[0];
  const last = stepPoints[stepPoints.length - 1];
  const sDir = sideOutwardNormal(sourceSide);
  const tDir = sideOutwardNormal(targetSide);

  if (srcVert) {
    if (Math.abs(first.x - p1.x) > 2) return false;
    if ((first.y - p1.y) * sDir.y < 4) return false;
  } else {
    if (Math.abs(first.y - p1.y) > 2) return false;
    if ((first.x - p1.x) * sDir.x < 4) return false;
  }

  if (tgtVert) {
    if (Math.abs(last.x - p2.x) > 2) return false;
    if ((last.y - p2.y) * tDir.y < 4) return false;
  } else {
    if (Math.abs(last.y - p2.y) > 2) return false;
    if ((last.x - p2.x) * tDir.x < 4) return false;
  }
  return true;
}

function simplifyOrthogonalPolyline(pts: Point[]): Point[] {
  const deduped: Point[] = [];
  for (const pt of pts) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) {
      deduped.push({ x: pt.x, y: pt.y });
    }
  }
  if (deduped.length <= 2) return deduped;
  const out: Point[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const a = out[out.length - 1];
    const b = deduped[i];
    const c = deduped[i + 1];
    const sameX = Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - c.x) < 0.5;
    const sameY = Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - c.y) < 0.5;
    if (!sameX && !sameY) {
      out.push(b);
    }
  }
  out.push(deduped[deduped.length - 1]);
  return out;
}

function axisAlignedSegmentIntersectsRect(
  a: Point,
  b: Point,
  r: ObstacleRect,
  pad: number
): boolean {
  const minX = r.x - pad;
  const maxX = r.x + r.width + pad;
  const minY = r.y - pad;
  const maxY = r.y + r.height + pad;
  if (maxX <= minX || maxY <= minY) return false;
  const segMinX = Math.min(a.x, b.x);
  const segMaxX = Math.max(a.x, b.x);
  const segMinY = Math.min(a.y, b.y);
  const segMaxY = Math.max(a.y, b.y);
  return segMaxX > minX && segMinX < maxX && segMaxY > minY && segMinY < maxY;
}

function isValidOrthogonalCandidate(
  pts: Point[],
  sDir: Point,
  tDir: Point,
  minStub: number
): boolean {
  if (pts.length < 2) return false;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = Math.abs(a.x - b.x);
    const dy = Math.abs(a.y - b.y);
    if (dx > 0.5 && dy > 0.5) return false;
    if (dx <= 0.5 && dy <= 0.5) return false;
  }
  const firstDot = (pts[1].x - pts[0].x) * sDir.x + (pts[1].y - pts[0].y) * sDir.y;
  const lastIdx = pts.length - 1;
  const lastDot =
    (pts[lastIdx - 1].x - pts[lastIdx].x) * tDir.x +
    (pts[lastIdx - 1].y - pts[lastIdx].y) * tDir.y;
  return firstDot >= minStub && lastDot >= minStub;
}

function scoreOrthogonalCandidate(
  pts: Point[],
  obstacles: ObstacleRect[]
): { hits: number; nearHits: number; bends: number; length: number } {
  let hits = 0;
  let nearHits = 0;
  let length = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    length += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    const isEndStub = i === 0 || i === pts.length - 2;
    for (const r of obstacles) {
      if (axisAlignedSegmentIntersectsRect(a, b, r, -2)) {
        hits++;
      } else if (!isEndStub && axisAlignedSegmentIntersectsRect(a, b, r, 8)) {
        nearHits++;
      }
    }
  }
  return {
    hits,
    nearHits,
    bends: Math.max(0, pts.length - 2),
    length,
  };
}

/**
 * Computes an orthogonal smoothstep polyline that always exits `p1` perpendicular to `sourceSide`
 * and enters `p2` perpendicular to `targetSide` with a minimum stub length, avoiding obstacles
 * and preferring the fewest bends and shortest total length.
 */
export function computeOrthogonalStepPolyline(
  p1: Point,
  p2: Point,
  sourceSide: HandleSide = 'bottom',
  targetSide: HandleSide = 'top',
  stubLen = 20,
  stepOffset?: number,
  obstacles: ObstacleRect[] = []
): Point[] {
  const sDir = sideOutwardNormal(sourceSide);
  const tDir = sideOutwardNormal(targetSide);
  const sStub: Point = { x: p1.x + sDir.x * stubLen, y: p1.y + sDir.y * stubLen };
  const tStub: Point = { x: p2.x + tDir.x * stubLen, y: p2.y + tDir.y * stubLen };
  const srcIsVert = sourceSide === 'top' || sourceSide === 'bottom';
  const tgtIsVert = targetSide === 'top' || targetSide === 'bottom';
  const hasOffset = typeof stepOffset === 'number' && Number.isFinite(stepOffset) && stepOffset !== 0;
  const offset = hasOffset ? stepOffset : 0;

  if (hasOffset) {
    if (srcIsVert && tgtIsVert) {
      const rawMidY = (sStub.y + tStub.y) / 2 + offset;
      const minAllowed = sDir.y > 0 ? sStub.y : -Infinity;
      const maxAllowed = sDir.y < 0 ? sStub.y : Infinity;
      const clampedFromSrc = Math.min(maxAllowed, Math.max(minAllowed, rawMidY));
      const minT = tDir.y > 0 ? tStub.y : -Infinity;
      const maxT = tDir.y < 0 ? tStub.y : Infinity;
      const midY = Math.min(maxT, Math.max(minT, clampedFromSrc));
      if (
        (midY - p1.y) * sDir.y >= stubLen - 1e-3 &&
        (midY - p2.y) * tDir.y >= stubLen - 1e-3
      ) {
        return [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2];
      }
      const midX = (sStub.x + tStub.x) / 2 + offset;
      return [p1, sStub, { x: midX, y: sStub.y }, { x: midX, y: tStub.y }, tStub, p2];
    }
    if (!srcIsVert && !tgtIsVert) {
      const rawMidX = (sStub.x + tStub.x) / 2 + offset;
      const minAllowed = sDir.x > 0 ? sStub.x : -Infinity;
      const maxAllowed = sDir.x < 0 ? sStub.x : Infinity;
      const clampedFromSrc = Math.min(maxAllowed, Math.max(minAllowed, rawMidX));
      const minT = tDir.x > 0 ? tStub.x : -Infinity;
      const maxT = tDir.x < 0 ? tStub.x : Infinity;
      const midX = Math.min(maxT, Math.max(minT, clampedFromSrc));
      if (
        (midX - p1.x) * sDir.x >= stubLen - 1e-3 &&
        (midX - p2.x) * tDir.x >= stubLen - 1e-3
      ) {
        return [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2];
      }
      const midY = (sStub.y + tStub.y) / 2 + offset;
      return [p1, sStub, { x: sStub.x, y: midY }, { x: tStub.x, y: midY }, tStub, p2];
    }
    if (srcIsVert && !tgtIsVert) {
      const midY = p2.y + offset;
      const clampedMidY = sDir.y > 0 ? Math.max(sStub.y, midY) : Math.min(sStub.y, midY);
      return [p1, { x: p1.x, y: clampedMidY }, { x: tStub.x, y: clampedMidY }, tStub, p2];
    }
    const midX = p2.x + offset;
    const clampedMidX = sDir.x > 0 ? Math.max(sStub.x, midX) : Math.min(sStub.x, midX);
    return [p1, { x: clampedMidX, y: p1.y }, { x: clampedMidX, y: tStub.y }, tStub, p2];
  }

  const clearance = 14;
  const xCoords = new Set<number>([
    Math.round((p1.x + p2.x) / 2),
    Math.round((sStub.x + tStub.x) / 2),
    Math.round(sStub.x),
    Math.round(tStub.x),
  ]);
  const yCoords = new Set<number>([
    Math.round((p1.y + p2.y) / 2),
    Math.round((sStub.y + tStub.y) / 2),
    Math.round(sStub.y),
    Math.round(tStub.y),
  ]);
  for (const r of obstacles) {
    xCoords.add(Math.round(r.x - clearance));
    xCoords.add(Math.round(r.x + r.width + clearance));
    yCoords.add(Math.round(r.y - clearance));
    yCoords.add(Math.round(r.y + r.height + clearance));
  }

  let bestPts: Point[] | null = null;
  let bestScore: { hits: number; nearHits: number; bends: number; length: number } | null = null;

  const evalTier = (candidates: Array<{ pts: Point[]; minStub: number }>): Point[] | null => {
    let tierBestPts: Point[] | null = null;
    let tierBestScore: { hits: number; nearHits: number; bends: number; length: number } | null = null;

    for (const cand of candidates) {
      const simplified = simplifyOrthogonalPolyline(cand.pts);
      if (!isValidOrthogonalCandidate(simplified, sDir, tDir, cand.minStub)) continue;
      const sc = scoreOrthogonalCandidate(simplified, obstacles);
      if (
        !tierBestScore ||
        sc.hits < tierBestScore.hits ||
        (sc.hits === tierBestScore.hits &&
          (sc.nearHits > 0 ? 1 : 0) < (tierBestScore.nearHits > 0 ? 1 : 0)) ||
        (sc.hits === tierBestScore.hits &&
          (sc.nearHits > 0 ? 1 : 0) === (tierBestScore.nearHits > 0 ? 1 : 0) &&
          (sc.bends < tierBestScore.bends ||
            (sc.bends === tierBestScore.bends && sc.length < tierBestScore.length - 1e-3)))
      ) {
        tierBestScore = sc;
        tierBestPts = simplified;
      }
      if (
        !bestScore ||
        sc.hits < bestScore.hits ||
        (sc.hits === bestScore.hits &&
          (sc.nearHits > 0 ? 1 : 0) < (bestScore.nearHits > 0 ? 1 : 0)) ||
        (sc.hits === bestScore.hits &&
          (sc.nearHits > 0 ? 1 : 0) === (bestScore.nearHits > 0 ? 1 : 0) &&
          (sc.bends < bestScore.bends ||
            (sc.bends === bestScore.bends && sc.length < bestScore.length - 1e-3)))
      ) {
        bestScore = sc;
        bestPts = simplified;
      }
    }

    if (tierBestPts && tierBestScore && tierBestScore.hits === 0 && tierBestScore.nearHits === 0) {
      return tierBestPts;
    }
    return null;
  };

  // Tier 1: 1-segment straight orthogonal (when aligned & facing)
  const hit1 = evalTier([{ pts: [p1, p2], minStub: 1 }]);
  if (hit1) return hit1;

  if (srcIsVert && tgtIsVert) {
    // Tier 2: 3-segment candidates (Z or U-shape)
    const facingMinStub =
      sourceSide !== targetSide
        ? Math.min(stubLen, Math.max(2, Math.abs(p2.y - p1.y) / 2 - 0.5))
        : stubLen - 1e-3;
    const tier3: Array<{ pts: Point[]; minStub: number }> = [];
    for (const midY of yCoords) {
      tier3.push({
        pts: [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2],
        minStub: facingMinStub,
      });
    }
    const hit3 = evalTier(tier3);
    if (hit3) return hit3;

    // Tier 3: 5-segment fallback / obstacle-detour candidates
    const exitYOpts = [
      sStub.y,
      ...Array.from(yCoords).filter((y) => (y - p1.y) * sDir.y >= stubLen - 1e-3),
    ].slice(0, 4);
    const enterYOpts = [
      tStub.y,
      ...Array.from(yCoords).filter((y) => (y - p2.y) * tDir.y >= stubLen - 1e-3),
    ].slice(0, 4);
    const tier5: Array<{ pts: Point[]; minStub: number }> = [];
    for (const sy of exitYOpts) {
      for (const ty of enterYOpts) {
        for (const midX of xCoords) {
          tier5.push({
            pts: [
              p1,
              { x: p1.x, y: sy },
              { x: midX, y: sy },
              { x: midX, y: ty },
              { x: p2.x, y: ty },
              p2,
            ],
            minStub: stubLen - 1e-3,
          });
        }
      }
    }
    const hit5 = evalTier(tier5);
    if (hit5) return hit5;
  } else if (!srcIsVert && !tgtIsVert) {
    // Tier 2: 3-segment candidates (Z or U-shape)
    const facingMinStub =
      sourceSide !== targetSide
        ? Math.min(stubLen, Math.max(2, Math.abs(p2.x - p1.x) / 2 - 0.5))
        : stubLen - 1e-3;
    const tier3: Array<{ pts: Point[]; minStub: number }> = [];
    for (const midX of xCoords) {
      tier3.push({
        pts: [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2],
        minStub: facingMinStub,
      });
    }
    const hit3 = evalTier(tier3);
    if (hit3) return hit3;

    // Tier 3: 5-segment fallback / obstacle-detour candidates
    const exitXOpts = [
      sStub.x,
      ...Array.from(xCoords).filter((x) => (x - p1.x) * sDir.x >= stubLen - 1e-3),
    ].slice(0, 4);
    const enterXOpts = [
      tStub.x,
      ...Array.from(xCoords).filter((x) => (x - p2.x) * tDir.x >= stubLen - 1e-3),
    ].slice(0, 4);
    const tier5: Array<{ pts: Point[]; minStub: number }> = [];
    for (const sx of exitXOpts) {
      for (const tx of enterXOpts) {
        for (const midY of yCoords) {
          tier5.push({
            pts: [
              p1,
              { x: sx, y: p1.y },
              { x: sx, y: midY },
              { x: tx, y: midY },
              { x: tx, y: p2.y },
              p2,
            ],
            minStub: stubLen - 1e-3,
          });
        }
      }
    }
    const hit5 = evalTier(tier5);
    if (hit5) return hit5;
  } else if (srcIsVert && !tgtIsVert) {
    // Tier 2: 2-segment L-shape
    const hit2 = evalTier([
      {
        pts: [p1, { x: p1.x, y: p2.y }, p2],
        minStub: Math.min(
          stubLen,
          Math.max(2, Math.min(Math.abs(p2.y - p1.y), Math.abs(p1.x - p2.x)) - 0.5)
        ),
      },
    ]);
    if (hit2) return hit2;

    // Tier 3: 4-segment candidates
    const tier4: Array<{ pts: Point[]; minStub: number }> = [];
    for (const midY of Array.from(yCoords).slice(0, 12)) {
      for (const midX of Array.from(xCoords).slice(0, 12)) {
        tier4.push({
          pts: [p1, { x: p1.x, y: midY }, { x: midX, y: midY }, { x: midX, y: p2.y }, p2],
          minStub: stubLen - 1e-3,
        });
      }
    }
    const hit4 = evalTier(tier4);
    if (hit4) return hit4;
  } else {
    // !srcIsVert && tgtIsVert
    // Tier 2: 2-segment L-shape
    const hit2 = evalTier([
      {
        pts: [p1, { x: p2.x, y: p1.y }, p2],
        minStub: Math.min(
          stubLen,
          Math.max(2, Math.min(Math.abs(p2.x - p1.x), Math.abs(p1.y - p2.y)) - 0.5)
        ),
      },
    ]);
    if (hit2) return hit2;

    // Tier 3: 4-segment candidates
    const tier4: Array<{ pts: Point[]; minStub: number }> = [];
    for (const midX of Array.from(xCoords).slice(0, 12)) {
      for (const midY of Array.from(yCoords).slice(0, 12)) {
        tier4.push({
          pts: [p1, { x: midX, y: p1.y }, { x: midX, y: midY }, { x: p2.x, y: midY }, p2],
          minStub: stubLen - 1e-3,
        });
      }
    }
    const hit4 = evalTier(tier4);
    if (hit4) return hit4;
  }

  if (bestPts) return bestPts;

  // Fallback
  const midX = (sStub.x + tStub.x) / 2;
  return [p1, sStub, { x: midX, y: sStub.y }, { x: midX, y: tStub.y }, tStub, p2];
}

/**
 * Updates a single adjustable middle segment of a smoothstep polyline while preserving
 * perpendicular entry/exit stubs at `p1` and `p2`.
 */
export function updateSmoothstepSegment(
  polyline: Point[],
  segmentIndex: number,
  newCoord: number,
  sourceSide: HandleSide = 'bottom',
  targetSide: HandleSide = 'top',
  stubLen = 20
): Point[] {
  if (polyline.length < 4 || segmentIndex < 1 || segmentIndex > polyline.length - 3) {
    return polyline.slice(1, -1);
  }
  const next = polyline.map((pt) => ({ ...pt }));
  const a = next[segmentIndex];
  const b = next[segmentIndex + 1];
  const isHoriz = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
  const p1 = next[0];
  const p2 = next[next.length - 1];
  const sDir = sideOutwardNormal(sourceSide);
  const tDir = sideOutwardNormal(targetSide);

  let coord = newCoord;
  if (isHoriz) {
    if (segmentIndex === 1 && (sourceSide === 'top' || sourceSide === 'bottom')) {
      coord = sDir.y > 0 ? Math.max(p1.y + stubLen, coord) : Math.min(p1.y - stubLen, coord);
    }
    if (segmentIndex === next.length - 3 && (targetSide === 'top' || targetSide === 'bottom')) {
      coord = tDir.y > 0 ? Math.max(p2.y + stubLen, coord) : Math.min(p2.y - stubLen, coord);
    }
    a.y = coord;
    b.y = coord;
  } else {
    if (segmentIndex === 1 && (sourceSide === 'left' || sourceSide === 'right')) {
      coord = sDir.x > 0 ? Math.max(p1.x + stubLen, coord) : Math.min(p1.x - stubLen, coord);
    }
    if (segmentIndex === next.length - 3 && (targetSide === 'left' || targetSide === 'right')) {
      coord = tDir.x > 0 ? Math.max(p2.x + stubLen, coord) : Math.min(p2.x - stubLen, coord);
    }
    a.x = coord;
    b.x = coord;
  }

  return next.slice(1, -1);
}

export function buildConnectorGeometryPath(params: {
  p1: Point;
  p2: Point;
  sourceSide?: HandleSide;
  targetSide?: HandleSide;
  routingType?: string;
  geometry?: ConnectorGeometry;
  bezierSteps?: number;
  borderRadius?: number;
  stubLen?: number;
  obstacles?: ObstacleRect[];
}): ConnectorGeometryPathResult {
  const {
    p1,
    p2,
    sourceSide = 'bottom',
    targetSide = 'top',
    routingType = 'smoothstep',
    geometry,
    bezierSteps = 24,
    borderRadius = 4,
    stubLen = 20,
    obstacles = [],
  } = params;

  if (routingType === 'straight') {
    const waypoints = geometry?.waypoints;
    if (waypoints && waypoints.length > 0) {
      const polyline = [p1, ...waypoints, p2];
      const path = polyline
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
        .join(' ');
      return { path, polyline };
    }
    return { path: null, polyline: [p1, p2] };
  }

  if (routingType === 'bezier') {
    const c1 = geometry?.controlPoint1 ?? getBezierControlOffset(p1, p2, sourceSide);
    const c2 = geometry?.controlPoint2 ?? getBezierControlOffset(p2, p1, targetSide);
    const polyline = sampleCubicBezier(p1, c1, c2, p2, bezierSteps);
    const hasCustomControl = Boolean(geometry?.controlPoint1 || geometry?.controlPoint2);
    const path = hasCustomControl
      ? `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`
      : null;
    return { path, polyline, controlPoints: { c1, c2 } };
  }

  // Smoothstep orthogonal waypoints with guaranteed perpendicular entry/exit stubs
  const customStepPoints = geometry?.stepPoints;
  const polyline =
    customStepPoints && isStepPointsCompatible(customStepPoints, p1, p2, sourceSide, targetSide)
      ? [p1, ...customStepPoints, p2]
      : computeOrthogonalStepPolyline(p1, p2, sourceSide, targetSide, stubLen, geometry?.stepOffset, obstacles);

  const path = buildRoundedOrthogonalPath(polyline, borderRadius);
  return { path, polyline };
}

export type ConnectorControlHandles =
  | {
      kind: 'straight';
      waypoints: Array<{ index: number; point: Point }>;
      segmentMidpoints: Array<{ insertIndex: number; point: Point }>;
    }
  | {
      kind: 'smoothstep';
      stepHandle: Point;
      axis: 'x' | 'y';
      segments: Array<{ index: number; point: Point; axis: 'x' | 'y' }>;
      polyline: Point[];
    }
  | {
      kind: 'bezier';
      c1: Point;
      c2: Point;
    };

/**
 * Computes interactive control handle positions for a selected connector.
 */
export function getConnectorControlHandles(params: {
  p1: Point;
  p2: Point;
  sourceSide?: HandleSide;
  targetSide?: HandleSide;
  routingType?: string;
  geometry?: ConnectorGeometry;
  obstacles?: ObstacleRect[];
}): ConnectorControlHandles {
  const {
    p1,
    p2,
    sourceSide = 'bottom',
    targetSide = 'top',
    routingType = 'smoothstep',
    geometry,
    obstacles = [],
  } = params;

  if (routingType === 'straight') {
    const wps = geometry?.waypoints ?? [];
    const pts = [p1, ...wps, p2];
    const waypoints = wps.map((point, index) => ({ index, point }));
    const segmentMidpoints: Array<{ insertIndex: number; point: Point }> = [];
    for (let i = 0; i < pts.length - 1; i++) {
      segmentMidpoints.push({
        insertIndex: i,
        point: {
          x: (pts[i].x + pts[i + 1].x) / 2,
          y: (pts[i].y + pts[i + 1].y) / 2,
        },
      });
    }
    return { kind: 'straight', waypoints, segmentMidpoints };
  }

  if (routingType === 'bezier') {
    const c1 = geometry?.controlPoint1 ?? getBezierControlOffset(p1, p2, sourceSide);
    const c2 = geometry?.controlPoint2 ?? getBezierControlOffset(p2, p1, targetSide);
    return { kind: 'bezier', c1, c2 };
  }

  // Smoothstep: expose handles for all intermediate orthogonal segments (excluding fixed entry/exit stubs)
  const { polyline } = buildConnectorGeometryPath({
    p1,
    p2,
    sourceSide,
    targetSide,
    routingType: 'smoothstep',
    geometry,
    obstacles,
  });

  const segments: Array<{ index: number; point: Point; axis: 'x' | 'y' }> = [];
  for (let i = 1; i <= polyline.length - 3; i++) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const isHoriz = Math.abs(a.y - b.y) <= Math.abs(a.x - b.x);
    if (Math.hypot(b.x - a.x, b.y - a.y) < 4) continue;
    segments.push({
      index: i,
      point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      axis: isHoriz ? 'y' : 'x',
    });
  }

  if (segments.length > 0) {
    return {
      kind: 'smoothstep',
      stepHandle: segments[0].point,
      axis: segments[0].axis,
      segments,
      polyline,
    };
  }

  const srcIsVert = sourceSide === 'top' || sourceSide === 'bottom';
  const corner = polyline[1] ?? { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  return {
    kind: 'smoothstep',
    stepHandle: corner,
    axis: srcIsVert ? 'y' : 'x',
    segments: [],
    polyline,
  };
}

/**
 * Samples a connector's geometry (straight, smoothstep, or bezier) into a polyline.
 */
export function sampleEdgePolyline(params: {
  p1: Point;
  p2: Point;
  sourceSide?: HandleSide;
  targetSide?: HandleSide;
  routingType?: string;
  bezierSteps?: number;
  geometry?: ConnectorGeometry;
  obstacles?: ObstacleRect[];
}): Point[] {
  return buildConnectorGeometryPath(params).polyline;
}

function findSegmentJumpsAgainstOthers(
  edgeId: string,
  p1: Point,
  p2: Point,
  otherSegments: Array<{ id: string; q1: Point; q2: Point }>,
  jumpRadius: number
): JumpArcData[] {
  const u = { x: p2.x - p1.x, y: p2.y - p1.y };
  const uLen = Math.hypot(u.x, u.y);
  if (uLen <= jumpRadius * 2.5) return [];

  const normU = { x: u.x / uLen, y: u.y / uLen };
  const minT = Math.max(0.05, (jumpRadius + 2) / uLen);
  const maxT = 1 - minT;
  const jumps: JumpArcData[] = [];

  for (const other of otherSegments) {
    if (other.id === edgeId) continue;
    const { q1, q2 } = other;
    const v = { x: q2.x - q1.x, y: q2.y - q1.y };
    const vLen = Math.hypot(v.x, v.y);
    if (vLen <= jumpRadius * 2.5) continue;

    const D = crossProduct2D(u, v);
    if (Math.abs(D) < 1e-6) continue;

    const w = { x: q1.x - p1.x, y: q1.y - p1.y };
    const t = crossProduct2D(w, v) / D;
    const s = crossProduct2D(w, u) / D;

    const minS = Math.max(0.05, (jumpRadius + 2) / vLen);
    const maxS = 1 - minS;

    if (t >= minT && t <= maxT && s >= minS && s <= maxS) {
      const s1IsHorizontal = Math.abs(u.y) < 1e-3;
      const s2IsVertical = Math.abs(v.x) < 1e-3;

      let s1ShouldJump = false;
      if (s1IsHorizontal && s2IsVertical) {
        s1ShouldJump = true;
      } else if (Math.abs(u.x) < 1e-3 && Math.abs(v.y) < 1e-3) {
        s1ShouldJump = false;
      } else {
        s1ShouldJump = edgeId < other.id;
      }

      if (s1ShouldJump) {
        const crossing: Point = {
          x: p1.x + t * u.x,
          y: p1.y + t * u.y,
        };
        jumps.push({
          t,
          crossingPoint: crossing,
          startPoint: {
            x: crossing.x - normU.x * jumpRadius,
            y: crossing.y - normU.y * jumpRadius,
          },
          endPoint: {
            x: crossing.x + normU.x * jumpRadius,
            y: crossing.y + normU.y * jumpRadius,
          },
          radius: jumpRadius,
        });
      }
    }
  }

  jumps.sort((a, b) => a.t - b.t);
  const filteredJumps: JumpArcData[] = [];
  let lastT = 0;
  for (let i = 0; i < jumps.length; i++) {
    const jump = jumps[i];
    if (i > 0 && (jump.t - lastT) * uLen < jumpRadius * 2.2) {
      continue;
    }
    lastT = jump.t;
    filteredJumps.push(jump);
  }
  return filteredJumps;
}

function getAdjacentDistinctPoint(
  points: Point[],
  startIdx: number,
  step: -1 | 1,
  refPt: Point,
  minDist = 1.0
): Point | null {
  for (let idx = startIdx + step; idx >= 0 && idx < points.length; idx += step) {
    const pt = points[idx];
    if (Math.hypot(pt.x - refPt.x, pt.y - refPt.y) > minDist) {
      return pt;
    }
  }
  return null;
}

/**
 * Verifies that an intersection at (t, s) between segment (p1->p2) of `polyline`
 * and segment (q1->q2) of `otherPoints` represents a genuine transverse crossing
 * rather than a shared trunk, T-junction, collinear branch-off, or non-crossing vertex touch.
 */
function isGenuinePolylineCrossing(
  polyline: Point[],
  segIdx: number,
  _p1: Point,
  u: Point,
  uLen: number,
  t: number,
  otherPoints: Point[],
  otherSegIdx: number,
  _q1: Point,
  v: Point,
  vLen: number,
  s: number
): boolean {
  const VERTEX_TOL_PX = 1.5;
  const SIN_EPS = 1e-3;
  const tTol = Math.min(0.25, Math.max(1e-4, VERTEX_TOL_PX / uLen));
  const sTol = Math.min(0.25, Math.max(1e-4, VERTEX_TOL_PX / vLen));
  const tAtStart = t <= tTol;
  const tAtEnd = t >= 1 - tTol;
  const sAtStart = s <= sTol;
  const sAtEnd = s >= 1 - sTol;
  const tAtBoundary = tAtStart || tAtEnd;
  const sAtBoundary = sAtStart || sAtEnd;

  // Strictly interior to both segments -> guaranteed transverse crossing
  if (!tAtBoundary && !sAtBoundary) {
    return true;
  }

  // Intersection lands on a vertex of `otherPoints`, strictly interior to `polyline` segment
  if (!tAtBoundary && sAtBoundary) {
    const k = sAtStart ? otherSegIdx : otherSegIdx + 1;
    if (k === 0 || k === otherPoints.length - 1) return false; // T-junction at endpoint
    const vertex = otherPoints[k];
    const qPrev = getAdjacentDistinctPoint(otherPoints, k, -1, vertex);
    const qNext = getAdjacentDistinctPoint(otherPoints, k, 1, vertex);
    if (!qPrev || !qNext) return false;
    const lenPrev = Math.hypot(qPrev.x - vertex.x, qPrev.y - vertex.y);
    const lenNext = Math.hypot(qNext.x - vertex.x, qNext.y - vertex.y);
    const sinPrev = crossProduct2D(u, { x: qPrev.x - vertex.x, y: qPrev.y - vertex.y }) / (uLen * lenPrev);
    const sinNext = crossProduct2D(u, { x: qNext.x - vertex.x, y: qNext.y - vertex.y }) / (uLen * lenNext);
    return (sinPrev > SIN_EPS && sinNext < -SIN_EPS) || (sinPrev < -SIN_EPS && sinNext > SIN_EPS);
  }

  // Intersection lands on a vertex of `polyline`, strictly interior to `otherPoints` segment
  if (tAtBoundary && !sAtBoundary) {
    const m = tAtStart ? segIdx : segIdx + 1;
    if (m === 0 || m === polyline.length - 1) return false; // T-junction at endpoint
    const vertex = polyline[m];
    const pPrev = getAdjacentDistinctPoint(polyline, m, -1, vertex);
    const pNext = getAdjacentDistinctPoint(polyline, m, 1, vertex);
    if (!pPrev || !pNext) return false;
    const lenPrev = Math.hypot(pPrev.x - vertex.x, pPrev.y - vertex.y);
    const lenNext = Math.hypot(pNext.x - vertex.x, pNext.y - vertex.y);
    const sinPrev = crossProduct2D(v, { x: pPrev.x - vertex.x, y: pPrev.y - vertex.y }) / (vLen * lenPrev);
    const sinNext = crossProduct2D(v, { x: pNext.x - vertex.x, y: pNext.y - vertex.y }) / (vLen * lenNext);
    return (sinPrev > SIN_EPS && sinNext < -SIN_EPS) || (sinPrev < -SIN_EPS && sinNext > SIN_EPS);
  }

  // Vertex-to-vertex intersection
  const m = tAtStart ? segIdx : segIdx + 1;
  const k = sAtStart ? otherSegIdx : otherSegIdx + 1;
  if (m === 0 || m === polyline.length - 1 || k === 0 || k === otherPoints.length - 1) {
    return false;
  }

  const pVertex = polyline[m];
  const qVertex = otherPoints[k];
  const pPrev = getAdjacentDistinctPoint(polyline, m, -1, pVertex);
  const pNext = getAdjacentDistinctPoint(polyline, m, 1, pVertex);
  const qPrev = getAdjacentDistinctPoint(otherPoints, k, -1, qVertex);
  const qNext = getAdjacentDistinctPoint(otherPoints, k, 1, qVertex);
  if (!pPrev || !pNext || !qPrev || !qNext) return false;

  const angA1 = Math.atan2(pPrev.y - pVertex.y, pPrev.x - pVertex.x);
  const normAngle = (a: number): number => {
    let d = (a - angA1) % (2 * Math.PI);
    if (d < 0) d += 2 * Math.PI;
    return d;
  };
  const a2 = normAngle(Math.atan2(pNext.y - pVertex.y, pNext.x - pVertex.x));
  const b1 = normAngle(Math.atan2(qPrev.y - qVertex.y, qPrev.x - qVertex.x));
  const b2 = normAngle(Math.atan2(qNext.y - qVertex.y, qNext.x - qVertex.x));

  const ANGLE_EPS = 1e-3;
  const near = (x: number, target: number): boolean =>
    Math.abs(x - target) < ANGLE_EPS ||
    Math.abs(x - target - 2 * Math.PI) < ANGLE_EPS ||
    Math.abs(x - target + 2 * Math.PI) < ANGLE_EPS;

  if (near(a2, 0) || near(b1, 0) || near(b2, 0) || near(b1, a2) || near(b2, a2)) {
    return false;
  }

  return (b1 < a2) !== (b2 < a2);
}

/**
 * Computes jump arcs along a polyline (keyed by global arc-length or segment index) against other edge polylines.
 * Supports both long straight/smoothstep segments and densely-sampled bezier curves.
 */
export function computeJumpArcsForPolyline(
  edgeId: string,
  polyline: Point[],
  otherPolylines: Array<{ id: string; points: Point[] }>,
  jumpRadius: number = 6
): Map<number, JumpArcData[]> {
  const result = new Map<number, JumpArcData[]>();
  if (polyline.length < 2) return result;

  const otherSegments: Array<{
    id: string;
    points: Point[];
    segIdx: number;
    q1: Point;
    q2: Point;
    endA: Point;
    endB: Point;
  }> = [];
  for (const other of otherPolylines) {
    if (other.id === edgeId || other.points.length < 2) continue;
    const endA = other.points[0];
    const endB = other.points[other.points.length - 1];
    for (let j = 0; j < other.points.length - 1; j++) {
      otherSegments.push({
        id: other.id,
        points: other.points,
        segIdx: j,
        q1: other.points[j],
        q2: other.points[j + 1],
        endA,
        endB,
      });
    }
  }

  if (otherSegments.length === 0) return result;

  // Compute cumulative arc lengths along polyline
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < polyline.length - 1; i++) {
    const len = Math.hypot(
      polyline[i + 1].x - polyline[i].x,
      polyline[i + 1].y - polyline[i].y
    );
    segLens.push(len);
    totalLen += len;
  }

  if (totalLen <= jumpRadius * 2.5) return result;

  const minArc = Math.max(totalLen * 0.03, jumpRadius + 2);
  const maxArc = totalLen - minArc;

  interface RawPolylineJump {
    segIdx: number;
    t: number;
    arcPos: number;
    jump: JumpArcData;
  }

  const rawJumps: RawPolylineJump[] = [];
  let cumLen = 0;

  for (let i = 0; i < polyline.length - 1; i++) {
    const p1 = polyline[i];
    const p2 = polyline[i + 1];
    const u = { x: p2.x - p1.x, y: p2.y - p1.y };
    const uLen = segLens[i];
    if (uLen < 1e-6) {
      cumLen += uLen;
      continue;
    }
    const normU = { x: u.x / uLen, y: u.y / uLen };

    for (const other of otherSegments) {
      const { q1, q2 } = other;
      const v = { x: q2.x - q1.x, y: q2.y - q1.y };
      const vLen = Math.hypot(v.x, v.y);
      if (vLen < 1e-6) continue;

      const D = crossProduct2D(u, v);
      // Require a genuine transverse crossing angle (>= ~14.5 deg) so shallow grazing curves don't break
      if (Math.abs(D) / (uLen * vLen) < 0.25) continue;

      const w = { x: q1.x - p1.x, y: q1.y - p1.y };
      const t = crossProduct2D(w, v) / D;
      const s = crossProduct2D(w, u) / D;

      if (t >= 0 && t <= 1 && s >= 0 && s <= 1) {
        if (
          !isGenuinePolylineCrossing(
            polyline,
            i,
            p1,
            u,
            uLen,
            t,
            other.points,
            other.segIdx,
            q1,
            v,
            vLen,
            s
          )
        ) {
          continue;
        }

        const arcPos = cumLen + t * uLen;
        if (arcPos < minArc || arcPos > maxArc) continue;

        const crossing: Point = {
          x: p1.x + t * u.x,
          y: p1.y + t * u.y,
        };
        const distToOtherStart = Math.hypot(crossing.x - other.endA.x, crossing.y - other.endA.y);
        const distToOtherEnd = Math.hypot(crossing.x - other.endB.x, crossing.y - other.endB.y);
        if (distToOtherStart < jumpRadius + 2 || distToOtherEnd < jumpRadius + 2) {
          continue;
        }

        const s1IsHorizontal = Math.abs(u.y) < 1e-3;
        const s2IsVertical = Math.abs(v.x) < 1e-3;

        let s1ShouldJump = false;
        if (s1IsHorizontal && s2IsVertical) {
          s1ShouldJump = true;
        } else if (Math.abs(u.x) < 1e-3 && Math.abs(v.y) < 1e-3) {
          s1ShouldJump = false;
        } else {
          s1ShouldJump = edgeId < other.id;
        }

        if (s1ShouldJump) {
          rawJumps.push({
            segIdx: i,
            t,
            arcPos,
            jump: {
              t,
              crossingPoint: crossing,
              startPoint: {
                x: crossing.x - normU.x * jumpRadius,
                y: crossing.y - normU.y * jumpRadius,
              },
              endPoint: {
                x: crossing.x + normU.x * jumpRadius,
                y: crossing.y + normU.y * jumpRadius,
              },
              radius: jumpRadius,
            },
          });
        }
      }
    }
    cumLen += uLen;
  }

  rawJumps.sort((a, b) => a.arcPos - b.arcPos);

  let lastArcPos = -Infinity;
  for (const item of rawJumps) {
    if (item.arcPos - lastArcPos < jumpRadius * 2.2) continue;
    lastArcPos = item.arcPos;
    const list = result.get(item.segIdx) || [];
    list.push(item.jump);
    result.set(item.segIdx, list);
  }

  return result;
}

/**
 * Builds an SVG path string for a polyline with clean Gap Breaks on intersecting segments.
 */
export function buildPolylineJumpSvgPath(
  polyline: Point[],
  segmentJumps: Map<number, JumpArcData[]>
): string {
  if (polyline.length === 0) return '';
  const allJumps: JumpArcData[] = [];
  for (const list of segmentJumps.values()) {
    allJumps.push(...list);
  }
  const isInsideGap = (pt: Point): boolean =>
    allJumps.some(
      (j) => Math.hypot(pt.x - j.crossingPoint.x, pt.y - j.crossingPoint.y) < j.radius - 0.5
    );

  let pathD = `M ${polyline[0].x.toFixed(2)} ${polyline[0].y.toFixed(2)}`;
  for (let i = 0; i < polyline.length - 1; i++) {
    const jumps = segmentJumps.get(i);
    if (jumps && jumps.length > 0) {
      for (const jump of jumps) {
        pathD += ` L ${jump.startPoint.x.toFixed(2)} ${jump.startPoint.y.toFixed(2)}`;
        pathD += ` M ${jump.endPoint.x.toFixed(2)} ${jump.endPoint.y.toFixed(2)}`;
      }
    }
    const nextPt = polyline[i + 1];
    if (!isInsideGap(nextPt)) {
      pathD += ` L ${nextPt.x.toFixed(2)} ${nextPt.y.toFixed(2)}`;
    }
  }
  return pathD;
}

/**
 * Evaluates a point and unit tangent along a polyline at normalized arc-length parameter `t` in [0, 1].
 */
export function evaluatePolylineAtT(
  points: Point[],
  t: number
): { point: Point; tangent: Point } {
  if (points.length === 0) {
    return { point: { x: 0, y: 0 }, tangent: { x: 1, y: 0 } };
  }
  if (points.length === 1) {
    return { point: { ...points[0] }, tangent: { x: 1, y: 0 } };
  }

  const clampedT = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0.5;
  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLengths.push(len);
    totalLength += len;
  }

  if (totalLength < 1e-6) {
    return { point: { ...points[0] }, tangent: { x: 1, y: 0 } };
  }

  const targetDist = clampedT * totalLength;
  let accum = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    const nextAccum = accum + segLen;
    if (targetDist <= nextAccum || i === segLengths.length - 1) {
      const localT = segLen > 1e-6 ? Math.min(1, Math.max(0, (targetDist - accum) / segLen)) : 0;
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const tangent =
        segLen > 1e-6 ? { x: dx / segLen, y: dy / segLen } : { x: 1, y: 0 };
      return {
        point: {
          x: a.x + localT * dx,
          y: a.y + localT * dy,
        },
        tangent,
      };
    }
    accum = nextAccum;
  }

  const last = points[points.length - 1];
  return { point: { ...last }, tangent: { x: 1, y: 0 } };
}

/**
 * Projects an arbitrary canvas point onto the closest point on a polyline, returning clamped `t` in [0, 1].
 */
export function projectPointOntoPolyline(
  points: Point[],
  target: Point
): { t: number; point: Point; distance: number } {
  if (points.length === 0) {
    return { t: 0.5, point: { x: 0, y: 0 }, distance: Infinity };
  }
  if (points.length === 1) {
    const dist = Math.hypot(target.x - points[0].x, target.y - points[0].y);
    return { t: 0, point: { ...points[0] }, distance: dist };
  }

  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLengths.push(len);
    totalLength += len;
  }

  if (totalLength < 1e-6) {
    const dist = Math.hypot(target.x - points[0].x, target.y - points[0].y);
    return { t: 0, point: { ...points[0] }, distance: dist };
  }

  let bestDist = Infinity;
  let bestPoint: Point = { ...points[0] };
  let bestAccum = 0;
  let accum = 0;

  for (let i = 0; i < segLengths.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby;
    const localT =
      abLenSq > 1e-9
        ? Math.min(1, Math.max(0, ((target.x - a.x) * abx + (target.y - a.y) * aby) / abLenSq))
        : 0;
    const proj = { x: a.x + localT * abx, y: a.y + localT * aby };
    const dist = Math.hypot(target.x - proj.x, target.y - proj.y);
    if (dist < bestDist) {
      bestDist = dist;
      bestPoint = proj;
      bestAccum = accum + localT * segLengths[i];
    }
    accum += segLengths[i];
  }

  const clampedT = Math.min(1, Math.max(0, bestAccum / totalLength));
  return { t: clampedT, point: bestPoint, distance: bestDist };
}

/**
 * Estimates rendered connector label dimensions (width, height) matching `ConnectorLabelOverlay`
 * (`max-w-[260px]`, `px-2 py-0.5`, `leading-snug`) for dynamic `above`/`below` clearance.
 */
export function estimateConnectorLabelSize(
  label: string,
  fontSize = 11,
  maxWidth = 260
): { width: number; height: number } {
  const safeText = label || '';
  const innerMaxW = Math.max(40, maxWidth - 16);
  const paragraphs = safeText.split(/\r?\n/);
  let totalLines = 0;
  let maxLineW = 0;

  for (const para of paragraphs) {
    if (!para) {
      totalLines += 1;
      continue;
    }
    let paraW = 0;
    for (let i = 0; i < para.length; i++) {
      const code = para.charCodeAt(i);
      const charW = code > 0x2e80 ? fontSize * 1.02 : fontSize * 0.62;
      paraW += charW;
    }
    const wrappedLines = Math.max(1, Math.ceil(paraW / innerMaxW));
    totalLines += wrappedLines;
    maxLineW = Math.max(maxLineW, wrappedLines > 1 ? innerMaxW : paraW);
  }

  const width = Math.min(maxWidth, Math.max(28, maxLineW + 16));
  const lineH = fontSize * 1.375;
  const height = Math.max(fontSize + 8, totalLines * lineH + 6);
  return { width, height };
}

function evaluateSmoothedNormalAtT(
  points: Point[],
  t: number,
  cornerRadius = 16
): { point: Point; normal: Point } {
  const { point, tangent } = evaluatePolylineAtT(points, t);
  if (points.length < 3) {
    return { point, normal: { x: tangent.y, y: -tangent.x } };
  }

  const clampedT = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0.5;
  const segLengths: number[] = [];
  const segTangents: Point[] = [];
  let totalLength = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.hypot(dx, dy);
    segLengths.push(len);
    segTangents.push(len > 1e-6 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 });
    totalLength += len;
  }

  if (totalLength < 1e-6) {
    return { point, normal: { x: tangent.y, y: -tangent.x } };
  }

  const targetDist = clampedT * totalLength;
  let accum = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    const nextAccum = accum + segLen;
    if (targetDist <= nextAccum || i === segLengths.length - 1) {
      let tx = segTangents[i].x;
      let ty = segTangents[i].y;
      const blendDist = Math.min(cornerRadius, segLen * 0.45);
      const distFromStart = targetDist - accum;
      const distToEnd = nextAccum - targetDist;

      if (i > 0 && blendDist > 1e-3 && distFromStart < blendDist) {
        const prevT = segTangents[i - 1];
        const prevBlend = Math.min(cornerRadius, segLengths[i - 1] * 0.45);
        const span = Math.max(1e-3, blendDist + prevBlend);
        const alpha = 0.5 + 0.5 * (distFromStart / Math.max(1e-3, blendDist));
        const smooth = alpha * alpha * (3 - 2 * alpha);
        if (span > 0) {
          tx = prevT.x * (1 - smooth) + segTangents[i].x * smooth;
          ty = prevT.y * (1 - smooth) + segTangents[i].y * smooth;
        }
      } else if (i < segLengths.length - 1 && blendDist > 1e-3 && distToEnd < blendDist) {
        const nextT = segTangents[i + 1];
        const alpha = 0.5 * (1 - distToEnd / Math.max(1e-3, blendDist));
        const smooth = alpha * alpha * (3 - 2 * alpha);
        tx = segTangents[i].x * (1 - smooth) + nextT.x * smooth;
        ty = segTangents[i].y * (1 - smooth) + nextT.y * smooth;
      }

      const normLen = Math.hypot(tx, ty);
      const utx = normLen > 1e-6 ? tx / normLen : tangent.x;
      const uty = normLen > 1e-6 ? ty / normLen : tangent.y;
      return { point, normal: { x: uty, y: -utx } };
    }
    accum = nextAccum;
  }

  return { point, normal: { x: tangent.y, y: -tangent.x } };
}

/**
 * Computes the label anchor position along a polyline with `above`, `below`, or `on-line` placement.
 * Smoothly blends normals across orthogonal corners and supports dynamic label-size clearance.
 */
export function computeLabelPositionWithPlacement(
  points: Point[],
  t: number,
  placement: ConnectorLabelPlacement = 'on-line',
  offsetOrSize: number | { width: number; height: number; gap?: number } = 18
): Point {
  const { point, normal } = evaluateSmoothedNormalAtT(points, t);
  if (placement === 'on-line') {
    return point;
  }

  const offsetPx =
    typeof offsetOrSize === 'number'
      ? offsetOrSize
      : Math.abs(normal.x) * (offsetOrSize.width / 2) +
        Math.abs(normal.y) * (offsetOrSize.height / 2) +
        (offsetOrSize.gap ?? 10);

  const sign = placement === 'above' ? 1 : -1;
  return {
    x: point.x + sign * offsetPx * normal.x,
    y: point.y + sign * offsetPx * normal.y,
  };
}

export const GraphRoutingEngine = {
  isPointInRect,
  lineSegmentsCross,
  isSegmentIntersectingRect,
  getNodeEndpoint,
  isEdgeInSelectionRect,
  findEdgesInSelectionRect,
  computeJumpArcsForEdge,
  buildJumpSvgPath,
  sampleEdgePolyline,
  computeJumpArcsForPolyline,
  buildPolylineJumpSvgPath,
  computeSmartLabelPosition,
  evaluatePolylineAtT,
  projectPointOntoPolyline,
  computeLabelPositionWithPlacement,
  estimateConnectorLabelSize,
};

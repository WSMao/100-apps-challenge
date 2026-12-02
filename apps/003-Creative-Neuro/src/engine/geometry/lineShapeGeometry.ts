/**
 * Creative-Neuro Geometry Engine - Line Shape Object Geometry
 * Path: src/engine/geometry/lineShapeGeometry.ts
 */

import type { Point } from '../../types/index.ts';

export const LINE_SHIFT_SNAP_ANGLES = [
  -150, -135, -120, -90, -60, -45, -30, 0, 30, 45, 60, 90, 120, 135, 150, 180,
] as const;

export function normalizeLineAngle(angleDeg: number): number {
  let a = ((angleDeg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return a === 0 ? 0 : a;
}

/**
 * Normalizes and optionally snaps a rotation angle in degrees.
 * When `shiftKey` is true, snaps to the nearest angle in {0, 30, 45, 60, 90}
 * (and their quadrant equivalents across (-180, 180]).
 */
export function snapLineRotationAngle(angleDeg: number, shiftKey: boolean): number {
  const normalized = normalizeLineAngle(angleDeg);
  if (!shiftKey) {
    const rounded = Math.round(normalized);
    return rounded === 0 ? 0 : rounded;
  }

  let bestAngle = 0;
  let bestDiff = Infinity;
  for (const candidate of LINE_SHIFT_SNAP_ANGLES) {
    // Handle wrap-around distance between -180 and 180
    const diff = Math.abs(normalizeLineAngle(normalized - candidate));
    if (diff < bestDiff) {
      bestDiff = diff;
      bestAngle = candidate;
    }
  }
  return bestAngle === 0 ? 0 : bestAngle;
}

export interface LineEndpointDragParams {
  center: Point;
  length: number;
  rotationDeg: number;
  endpoint: 'start' | 'end';
  delta: Point;
  shiftKey: boolean;
  minLength?: number;
}

export interface LineEndpointDragResult {
  center: Point;
  length: number;
  rotationDeg: number;
}

/**
 * Computes new center, length, and rotation when dragging a line shape's start or end endpoint.
 * When `shiftKey` is true, locks the line's direction (angle remains unchanged) and projects
 * the drag delta onto the line's unit direction vector.
 */
export function computeLineEndpointDrag({
  center,
  length,
  rotationDeg,
  endpoint,
  delta,
  shiftKey,
  minLength = 20,
}: LineEndpointDragParams): LineEndpointDragResult {
  const rad = (rotationDeg * Math.PI) / 180;
  const dirX = Math.cos(rad);
  const dirY = Math.sin(rad);
  const half = length / 2;

  const start: Point = {
    x: center.x - dirX * half,
    y: center.y - dirY * half,
  };
  const end: Point = {
    x: center.x + dirX * half,
    y: center.y + dirY * half,
  };

  if (shiftKey) {
    const projected = delta.x * dirX + delta.y * dirY;
    if (endpoint === 'end') {
      const nextLength = Math.max(minLength, length + projected);
      const nextEnd: Point = {
        x: start.x + dirX * nextLength,
        y: start.y + dirY * nextLength,
      };
      return {
        center: {
          x: (start.x + nextEnd.x) / 2,
          y: (start.y + nextEnd.y) / 2,
        },
        length: nextLength,
        rotationDeg,
      };
    } else {
      const nextLength = Math.max(minLength, length - projected);
      const nextStart: Point = {
        x: end.x - dirX * nextLength,
        y: end.y - dirY * nextLength,
      };
      return {
        center: {
          x: (nextStart.x + end.x) / 2,
          y: (nextStart.y + end.y) / 2,
        },
        length: nextLength,
        rotationDeg,
      };
    }
  }

  if (endpoint === 'end') {
    const rawEnd: Point = { x: end.x + delta.x, y: end.y + delta.y };
    const dx = rawEnd.x - start.x;
    const dy = rawEnd.y - start.y;
    const rawLen = Math.hypot(dx, dy);
    const nextLength = Math.max(minLength, rawLen);
    const ux = rawLen > 1e-6 ? dx / rawLen : dirX;
    const uy = rawLen > 1e-6 ? dy / rawLen : dirY;
    const nextEnd: Point = {
      x: start.x + ux * nextLength,
      y: start.y + uy * nextLength,
    };
    return {
      center: {
        x: (start.x + nextEnd.x) / 2,
        y: (start.y + nextEnd.y) / 2,
      },
      length: nextLength,
      rotationDeg: normalizeLineAngle((Math.atan2(uy, ux) * 180) / Math.PI),
    };
  } else {
    const rawStart: Point = { x: start.x + delta.x, y: start.y + delta.y };
    const dx = end.x - rawStart.x;
    const dy = end.y - rawStart.y;
    const rawLen = Math.hypot(dx, dy);
    const nextLength = Math.max(minLength, rawLen);
    const ux = rawLen > 1e-6 ? dx / rawLen : dirX;
    const uy = rawLen > 1e-6 ? dy / rawLen : dirY;
    const nextStart: Point = {
      x: end.x - ux * nextLength,
      y: end.y - uy * nextLength,
    };
    return {
      center: {
        x: (nextStart.x + end.x) / 2,
        y: (nextStart.y + end.y) / 2,
      },
      length: nextLength,
      rotationDeg: normalizeLineAngle((Math.atan2(uy, ux) * 180) / Math.PI),
    };
  }
}

export interface LineArrowPointsParams {
  tipX: number;
  tipY: number;
  direction: 'start' | 'end';
  arrowSize?: number;
}

/**
 * Computes SVG polygon `points` string for a horizontal line's start or end arrowhead.
 */
export function getLineArrowPoints({
  tipX,
  tipY,
  direction,
  arrowSize = 10,
}: LineArrowPointsParams): string {
  const size = Math.max(4, arrowSize);
  const halfSpread = Number((size * 0.6).toFixed(2));
  const baseX = direction === 'end' ? tipX - size : tipX + size;
  const topY = Number((tipY - halfSpread).toFixed(2));
  const bottomY = Number((tipY + halfSpread).toFixed(2));
  return `${tipX},${tipY} ${baseX},${topY} ${baseX},${bottomY}`;
}

/**
 * Creative-Neuro TDD Test Suite — Issue #80
 * Unify MindMap internal connectors with Page connector routing, geometry controls, and perimeter anchors
 */

import { describe, it, expect } from 'vitest';
import {
  buildMindMapEdgePath,
} from '../src/engine/mindmap/mindmapDocumentEngine.ts';
import type { NeuroNode } from '../src/types/index.ts';

function makeNode(id: string, x: number, y: number, width = 160, height = 60): NeuroNode {
  return {
    id,
    type: 'shape',
    position: { x, y },
    width,
    height,
    data: { label: id, isMindMapNode: true },
  };
}

describe('Issue #80: MindMap Internal Connector Parity with Page Connectors', () => {
  it('uses graphRoutingEngine minimum-bend smoothstep routing and obstacle avoidance for connectors', () => {
    const src = makeNode('n1', 0, 0, 160, 60);
    const tgt = makeNode('n2', 240, 0, 160, 60);
    // Same-side bottom -> bottom should produce 3 segments (4 points), not 5 segments
    const geom = buildMindMapEdgePath(
      src,
      tgt,
      'smoothstep',
      { isBranch: false, sourceHandle: 'bottom', targetHandle: 'bottom' },
      [src, tgt]
    );
    expect(geom.polyline).toBeDefined();
    expect(geom.polyline!.length).toBe(4);
    expect(geom.polyline![0]).toEqual({ x: 80, y: 60 });
    expect(geom.polyline![3]).toEqual({ x: 320, y: 60 });

    // Obstacle blocking the direct horizontal bridge between right(160, 30) and left(400, 30)
    const farTgt = makeNode('n3', 400, 0, 160, 60);
    const blocker = makeNode('obs', 220, -20, 120, 100);
    const avoided = buildMindMapEdgePath(
      src,
      farTgt,
      'smoothstep',
      { isBranch: false, sourceHandle: 'right', targetHandle: 'left' },
      [src, farTgt, blocker]
    );
    expect(avoided.polyline).toBeDefined();
    for (let i = 0; i < avoided.polyline!.length - 1; i++) {
      const a = avoided.polyline![i];
      const b = avoided.polyline![i + 1];
      const segMinX = Math.min(a.x, b.x);
      const segMaxX = Math.max(a.x, b.x);
      const segMinY = Math.min(a.y, b.y);
      const segMaxY = Math.max(a.y, b.y);
      const hitsBlocker = segMaxX > 222 && segMinX < 338 && segMaxY > -18 && segMinY < 78;
      expect(hitsBlocker).toBe(false);
    }
  });

  it('honors custom ConnectorGeometry (stepPoints, waypoints, controlPoint1/2) and free perimeter anchors', () => {
    const src = makeNode('n1', 0, 0, 160, 60);
    const tgt = makeNode('n2', 300, 100, 160, 60);

    // 1. Free perimeter anchors (bottom offset=0.25 -> x=40,y=60; top offset=0.75 -> x=420,y=100)
    const anchored = buildMindMapEdgePath(
      src,
      tgt,
      'straight',
      { isBranch: false },
      [src, tgt],
      {
        sourceAnchor: { side: 'bottom', offset: 0.25 },
        targetAnchor: { side: 'top', offset: 0.75 },
        geometry: { waypoints: [{ x: 200, y: 120 }] },
      }
    );
    expect(anchored.pathD).toBe('M 40 60 L 200 120 L 420 100');

    // 2. Smoothstep custom stepPoints
    const customStep = buildMindMapEdgePath(
      src,
      tgt,
      'smoothstep',
      { isBranch: false, sourceHandle: 'right', targetHandle: 'left' },
      [src, tgt],
      {
        geometry: {
          stepPoints: [
            { x: 250, y: 30 },
            { x: 250, y: 130 },
          ],
        },
      }
    );
    expect(customStep.polyline).toEqual([
      { x: 160, y: 30 },
      { x: 250, y: 30 },
      { x: 250, y: 130 },
      { x: 300, y: 130 },
    ]);

    // 3. Bezier custom control points
    const customBezier = buildMindMapEdgePath(
      src,
      tgt,
      'bezier',
      { isBranch: false, sourceHandle: 'right', targetHandle: 'left' },
      [src, tgt],
      {
        geometry: {
          controlPoint1: { x: 210, y: -40 },
          controlPoint2: { x: 260, y: 200 },
        },
      }
    );
    expect(customBezier.pathD).toBe('M 160 30 C 210 -40, 260 200, 300 130');
  });

  it('positions connector labels using labelT and above/below/on-line placement', () => {
    const src = makeNode('n1', 0, 0, 100, 40);
    const tgt = makeNode('n2', 300, 0, 100, 40);
    const above = buildMindMapEdgePath(
      src,
      tgt,
      'straight',
      { isBranch: false, sourceHandle: 'right', targetHandle: 'left' },
      [src, tgt],
      {
        label: 'Status',
        labelT: 0.25,
        labelPlacement: 'above',
      }
    );
    const below = buildMindMapEdgePath(
      src,
      tgt,
      'straight',
      { isBranch: false, sourceHandle: 'right', targetHandle: 'left' },
      [src, tgt],
      {
        label: 'Status',
        labelT: 0.25,
        labelPlacement: 'below',
      }
    );
    expect(above.labelX).toBeCloseTo(150, 1);
    expect(below.labelX).toBeCloseTo(150, 1);
    expect(above.labelY).toBeLessThan(20);
    expect(below.labelY).toBeGreaterThan(20);
  });
});

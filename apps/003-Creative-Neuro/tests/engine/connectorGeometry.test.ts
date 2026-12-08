/**
 * Creative-Neuro Algorithmic Unit Tests - Connector Geometry & Perimeter Anchors
 * Target: tests/engine/connectorGeometry.test.ts
 *
 * Verifies:
 * - Arbitrary perimeter anchor resolution (resolvePerimeterAnchorPoint, getNodeEndpoint)
 * - Point-to-perimeter projection with optional center snapping (projectPointToNodePerimeter)
 * - Custom connector geometry paths & polyline sampling for straight/smoothstep/bezier
 * - Interactive control handle coordinate calculation
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePerimeterAnchorPoint,
  projectPointToNodePerimeter,
  getNodeEndpoint,
  sampleEdgePolyline,
  buildConnectorGeometryPath,
  getConnectorControlHandles,
} from '../../src/engine/index.ts';

describe('Connector Geometry & Perimeter Anchors Engine', () => {
  describe('1. Perimeter Anchor Resolution', () => {
    const rect = { x: 100, y: 200, width: 200, height: 80 };

    it('CG-ANC-01: resolves arbitrary normalized offsets along all 4 sides', () => {
      assert.deepStrictEqual(
        resolvePerimeterAnchorPoint(rect, { side: 'top', offset: 0.25 }),
        { x: 150, y: 200 }
      );
      assert.deepStrictEqual(
        resolvePerimeterAnchorPoint(rect, { side: 'bottom', offset: 0.75 }),
        { x: 250, y: 280 }
      );
      assert.deepStrictEqual(
        resolvePerimeterAnchorPoint(rect, { side: 'left', offset: 0.2 }),
        { x: 100, y: 216 }
      );
      assert.deepStrictEqual(
        resolvePerimeterAnchorPoint(rect, { side: 'right', offset: 0.8 }),
        { x: 300, y: 264 }
      );
    });

    it('CG-ANC-02: clamps out-of-range offsets to [0, 1]', () => {
      assert.deepStrictEqual(
        resolvePerimeterAnchorPoint(rect, { side: 'top', offset: -0.5 }),
        { x: 100, y: 200 }
      );
      assert.deepStrictEqual(
        resolvePerimeterAnchorPoint(rect, { side: 'bottom', offset: 1.5 }),
        { x: 300, y: 280 }
      );
    });

    it('CG-ANC-03: getNodeEndpoint uses custom anchor when provided and falls back to handleId center otherwise', () => {
      const node = { position: { x: 100, y: 200 }, width: 200, height: 80 };
      assert.deepStrictEqual(
        getNodeEndpoint(node, 'top', true, { side: 'right', offset: 0.25 }),
        { x: 300, y: 220 }
      );
      assert.deepStrictEqual(
        getNodeEndpoint(node, 'top', true),
        { x: 200, y: 200 }
      );
    });
  });

  describe('2. Point-to-Perimeter Projection', () => {
    const rect = { x: 100, y: 200, width: 200, height: 100 };

    it('CG-PRJ-01: projects external points onto the nearest perimeter side and offset', () => {
      // Nearest to top edge at x=150 (offset 0.25)
      const topProj = projectPointToNodePerimeter({ x: 150, y: 180 }, rect, 0);
      assert.strictEqual(topProj.side, 'top');
      assert.strictEqual(topProj.offset, 0.25);
      assert.deepStrictEqual(topProj.point, { x: 150, y: 200 });

      // Nearest to right edge at y=280 (offset 0.8)
      const rightProj = projectPointToNodePerimeter({ x: 320, y: 280 }, rect, 0);
      assert.strictEqual(rightProj.side, 'right');
      assert.strictEqual(rightProj.offset, 0.8);
      assert.deepStrictEqual(rightProj.point, { x: 300, y: 280 });
    });

    it('CG-PRJ-02: projects interior points onto the closest perimeter edge', () => {
      const proj = projectPointToNodePerimeter({ x: 110, y: 240 }, rect, 0);
      assert.strictEqual(proj.side, 'left');
      assert.strictEqual(proj.offset, 0.4);
      assert.deepStrictEqual(proj.point, { x: 100, y: 240 });
    });

    it('CG-PRJ-03: snaps offset to 0.5 when within snapThreshold of center', () => {
      const proj = projectPointToNodePerimeter({ x: 197, y: 195 }, rect, 0.04);
      assert.strictEqual(proj.side, 'top');
      assert.strictEqual(proj.offset, 0.5);
      assert.deepStrictEqual(proj.point, { x: 200, y: 200 });
    });
  });

  describe('3. Custom Connector Geometry (Line, Step, Curve)', () => {
    const p1 = { x: 0, y: 0 };
    const p2 = { x: 200, y: 100 };

    it('CG-GEO-01: straight connector with waypoints produces custom polyline and SVG M/L path', () => {
      const waypoints = [
        { x: 50, y: 120 },
        { x: 150, y: 20 },
      ];
      const res = buildConnectorGeometryPath({
        p1,
        p2,
        routingType: 'straight',
        geometry: { waypoints },
      });

      assert.deepStrictEqual(res.polyline, [p1, ...waypoints, p2]);
      assert.ok(res.path && res.path.includes('M 0 0') && res.path.includes('L 50 120') && res.path.includes('L 150 20') && res.path.includes('L 200 100'));

      const sampled = sampleEdgePolyline({
        p1,
        p2,
        routingType: 'straight',
        geometry: { waypoints },
      });
      assert.deepStrictEqual(sampled, [p1, ...waypoints, p2]);
    });

    it('CG-GEO-02: smoothstep connector with stepOffset shifts middle segment and produces rounded orthogonal SVG path', () => {
      const res = buildConnectorGeometryPath({
        p1,
        p2,
        sourceSide: 'bottom',
        targetSide: 'top',
        routingType: 'smoothstep',
        geometry: { stepOffset: 30 },
      });

      // Default midY = 50, with stepOffset = 30 -> midY = 80
      assert.deepStrictEqual(res.polyline, [
        { x: 0, y: 0 },
        { x: 0, y: 80 },
        { x: 200, y: 80 },
        { x: 200, y: 100 },
      ]);
      assert.ok(res.path && res.path.startsWith('M 0 0') && res.path.includes('Q '));
    });

    it('CG-GEO-03: bezier connector with custom controlPoint1/controlPoint2 uses exact cubic bezier C command and samples curve', () => {
      const c1 = { x: 40, y: 180 };
      const c2 = { x: 160, y: -40 };
      const res = buildConnectorGeometryPath({
        p1,
        p2,
        sourceSide: 'right',
        targetSide: 'left',
        routingType: 'bezier',
        geometry: { controlPoint1: c1, controlPoint2: c2 },
      });

      assert.strictEqual(res.path, 'M 0 0 C 40 180, 160 -40, 200 100');
      assert.strictEqual(res.polyline.length, 25);
      // Midpoint at t=0.5 of cubic bezier (0,0), (40,180), (160,-40), (200,100)
      // x(0.5) = 0.125*0 + 0.375*40 + 0.375*160 + 0.125*200 = 15 + 60 + 25 = 100
      // y(0.5) = 0.125*0 + 0.375*180 + 0.375*(-40) + 0.125*100 = 67.5 - 15 + 12.5 = 65
      assert.strictEqual(res.polyline[12].x, 100);
      assert.strictEqual(res.polyline[12].y, 65);
    });

    it('CG-GEO-04: getConnectorControlHandles returns handles for straight, smoothstep, and bezier', () => {
      const straightHandles = getConnectorControlHandles({
        p1,
        p2,
        routingType: 'straight',
        geometry: { waypoints: [{ x: 100, y: 0 }] },
      });
      assert.strictEqual(straightHandles.kind, 'straight');
      if (straightHandles.kind === 'straight') {
        assert.strictEqual(straightHandles.waypoints.length, 1);
        assert.strictEqual(straightHandles.segmentMidpoints.length, 2);
        assert.deepStrictEqual(straightHandles.segmentMidpoints[0].point, { x: 50, y: 0 });
      }

      const stepHandles = getConnectorControlHandles({
        p1,
        p2,
        sourceSide: 'bottom',
        targetSide: 'top',
        routingType: 'smoothstep',
        geometry: { stepOffset: 20 },
      });
      assert.strictEqual(stepHandles.kind, 'smoothstep');
      if (stepHandles.kind === 'smoothstep') {
        assert.strictEqual(stepHandles.axis, 'y');
        assert.deepStrictEqual(stepHandles.stepHandle, { x: 100, y: 70 });
      }

      const bezierHandles = getConnectorControlHandles({
        p1,
        p2,
        sourceSide: 'right',
        targetSide: 'left',
        routingType: 'bezier',
        geometry: { controlPoint1: { x: 80, y: 10 } },
      });
      assert.strictEqual(bezierHandles.kind, 'bezier');
      if (bezierHandles.kind === 'bezier') {
        assert.deepStrictEqual(bezierHandles.c1, { x: 80, y: 10 });
        assert.ok(bezierHandles.c2.x < p2.x); // default left-side offset
      }
    });
  });
});

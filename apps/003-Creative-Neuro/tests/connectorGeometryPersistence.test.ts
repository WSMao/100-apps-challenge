/**
 * Connector Geometry & Perimeter Anchors - Store, Persistence & SVG Export Tests
 * Target: tests/connectorGeometryPersistence.test.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  exportProjectAsJson,
  importProjectFromJson,
  exportCanvasAsSvg,
} from '../src/utils/exportUtils.ts';
import {
  computeOrthogonalStepPolyline,
  updateSmoothstepSegment,
  getConnectorControlHandles,
} from '../src/engine/index.ts';

describe('Connector Geometry & Perimeter Anchors Persistence & Export', () => {
  beforeEach(() => {
    useProjectStore.getState().resetStore?.();
  });

  it('clears sourceAnchor/targetAnchor when reconnectEdge changes endpoint node or handle', () => {
    const store = useProjectStore.getState();
    const n1 = store.addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 100,
      height: 60,
      data: { label: 'A' },
    });
    const n2 = store.addNode({
      type: 'shape',
      position: { x: 300, y: 0 },
      width: 100,
      height: 60,
      data: { label: 'B' },
    });
    const n3 = store.addNode({
      type: 'shape',
      position: { x: 300, y: 200 },
      width: 100,
      height: 60,
      data: { label: 'C' },
    });

    const edgeId = store.addEdge({
      source: n1,
      target: n2,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: {
        routingType: 'straight',
        sourceAnchor: { side: 'right', offset: 0.25 },
        targetAnchor: { side: 'left', offset: 0.75 },
      },
    });

    // Reconnect target to n3
    store.reconnectEdge(edgeId, {
      source: n1,
      target: n3,
      sourceHandle: 'right',
      targetHandle: 'top',
    });

    const updated = useProjectStore.getState().edges[edgeId];
    expect(updated.target).toBe(n3);
    expect(updated.data?.sourceAnchor).toEqual({ side: 'right', offset: 0.25 });
    expect(updated.data?.targetAnchor).toBeUndefined();
  });

  it('persists sourceAnchor, targetAnchor, and custom geometry across .neuro.json export/import', () => {
    const store = useProjectStore.getState();
    const n1 = store.addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 120,
      height: 60,
      data: { label: 'Source' },
    });
    const n2 = store.addNode({
      type: 'shape',
      position: { x: 300, y: 120 },
      width: 120,
      height: 60,
      data: { label: 'Target' },
    });

    const edgeId = store.addEdge({
      source: n1,
      target: n2,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: {
        routingType: 'bezier',
        sourceAnchor: { side: 'bottom', offset: 0.2 },
        targetAnchor: { side: 'top', offset: 0.8 },
        geometry: {
          controlPoint1: { x: 50, y: 200 },
          controlPoint2: { x: 350, y: -20 },
        },
      },
    });

    const json = exportProjectAsJson(useProjectStore.getState());
    // Clear and re-import
    const imported = importProjectFromJson(json);
    const restoredEdge = imported.edges[edgeId];

    expect(restoredEdge).toBeDefined();
    expect(restoredEdge.data?.sourceAnchor).toEqual({ side: 'bottom', offset: 0.2 });
    expect(restoredEdge.data?.targetAnchor).toEqual({ side: 'top', offset: 0.8 });
    expect(restoredEdge.data?.geometry).toEqual({
      controlPoint1: { x: 50, y: 200 },
      controlPoint2: { x: 350, y: -20 },
    });
  });

  it('exportPageToSvg renders custom perimeter anchors and geometry for straight, smoothstep, and bezier WYSIWYG', () => {
    const store = useProjectStore.getState();
    const n1 = store.addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 100,
      height: 100,
      data: { label: 'N1' },
    });
    const n2 = store.addNode({
      type: 'shape',
      position: { x: 200, y: 0 },
      width: 100,
      height: 100,
      data: { label: 'N2' },
    });

    // 1. Straight with waypoints + custom perimeter anchors
    // n1 top@0.2 -> (20, 0), n2 bottom@0.8 -> (280, 100)
    store.addEdge({
      source: n1,
      target: n2,
      sourceHandle: 'top',
      targetHandle: 'bottom',
      data: {
        routingType: 'straight',
        sourceAnchor: { side: 'top', offset: 0.2 },
        targetAnchor: { side: 'bottom', offset: 0.8 },
        geometry: { waypoints: [{ x: 150, y: -40 }] },
      },
    });

    // 2. Bezier with custom control points
    store.addEdge({
      source: n1,
      target: n2,
      sourceHandle: 'right',
      targetHandle: 'left',
      data: {
        routingType: 'bezier',
        geometry: {
          controlPoint1: { x: 120, y: 180 },
          controlPoint2: { x: 180, y: -80 },
        },
      },
    });

    // 3. Smoothstep with custom stepOffset
    store.addEdge({
      source: n1,
      target: n2,
      sourceHandle: 'bottom',
      targetHandle: 'top',
      data: {
        routingType: 'smoothstep',
        geometry: { stepOffset: 45 },
      },
    });

    // Disable pageLineJump so we assert exact un-jumped path commands
    store.setPageLineJump(false);

    const svg = exportCanvasAsSvg(useProjectStore.getState());
    // Straight waypoint path
    expect(svg).toContain('M 20 0 L 150 -40 L 280 100');
    // Bezier custom control points
    expect(svg).toContain('M 100 50 C 120 180, 180 -80, 200 50');
    // Smoothstep U-turn (bottom y=100 -> top y=0) preserves 20px perpendicular stubs
    expect(svg).toContain('Q 50 120');
  });

  it('smoothstep always exits and enters perpendicular to object borders and exposes all middle segments', () => {
    // U-turn: bottom (100, 100) -> top (200, 20)
    const poly = computeOrthogonalStepPolyline(
      { x: 100, y: 100 },
      { x: 200, y: 20 },
      'bottom',
      'top',
      20
    );
    expect(poly.length).toBe(6);
    // First segment exits downward (perpendicular to bottom)
    expect(poly[1].x).toBe(100);
    expect(poly[1].y).toBe(120);
    // Last segment enters downward into top (from y=0 to y=20)
    expect(poly[poly.length - 2].x).toBe(200);
    expect(poly[poly.length - 2].y).toBe(0);

    const handles = getConnectorControlHandles({
      p1: { x: 100, y: 100 },
      p2: { x: 200, y: 20 },
      sourceSide: 'bottom',
      targetSide: 'top',
      routingType: 'smoothstep',
    });
    expect(handles.kind).toBe('smoothstep');
    if (handles.kind === 'smoothstep') {
      // 3 adjustable middle segments (excludes fixed first & last stubs)
      expect(handles.segments.length).toBe(3);
      const updatedSteps = updateSmoothstepSegment(
        poly,
        handles.segments[1].index,
        175,
        'bottom',
        'top'
      );
      expect(updatedSteps[1].x).toBe(175);
      expect(updatedSteps[2].x).toBe(175);
      // Entry/exit stubs stay perpendicular
      expect(updatedSteps[0].x).toBe(100);
      expect(updatedSteps[updatedSteps.length - 1].x).toBe(200);
    }
  });

  it('uses minimum bends (3 segments instead of 5) for same-side and close facing ports, and avoids obstacles', () => {
    // 1. Same-side bottom -> bottom should use 3 segments (4 points), not 5 segments
    const sameSide = computeOrthogonalStepPolyline(
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      'bottom',
      'bottom',
      20
    );
    expect(sameSide.length).toBe(4);
    expect(sameSide[1]).toEqual({ x: 100, y: 120 });
    expect(sameSide[2]).toEqual({ x: 300, y: 120 });

    // 2. Facing right -> left that are 30px apart (< 2 * stubLen=40) should use 3 segments (4 points)
    const closeFacing = computeOrthogonalStepPolyline(
      { x: 100, y: 100 },
      { x: 130, y: 200 },
      'right',
      'left',
      20
    );
    expect(closeFacing.length).toBe(4);
    expect(closeFacing[1]).toEqual({ x: 115, y: 100 });
    expect(closeFacing[2]).toEqual({ x: 115, y: 200 });

    // 3. Obstacle avoidance: obstacle sits directly over the midpoint bridge (x=150..250, y=100..200)
    const obstacle = { x: 150, y: 100, width: 100, height: 100 };
    const avoided = computeOrthogonalStepPolyline(
      { x: 100, y: 150 },
      { x: 300, y: 150 },
      'right',
      'left',
      20,
      undefined,
      [obstacle]
    );
    // Must not pass through interior of obstacle [152..248] x [102..198]
    for (let i = 0; i < avoided.length - 1; i++) {
      const a = avoided[i];
      const b = avoided[i + 1];
      const segMinX = Math.min(a.x, b.x);
      const segMaxX = Math.max(a.x, b.x);
      const segMinY = Math.min(a.y, b.y);
      const segMaxY = Math.max(a.y, b.y);
      const hitsInterior = segMaxX > 152 && segMinX < 248 && segMaxY > 102 && segMinY < 198;
      expect(hitsInterior).toBe(false);
    }
  });
});

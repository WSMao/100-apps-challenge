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
    // Smoothstep custom stepOffset (midY = (100+0)/2 + 45 = 95)
    expect(svg).toContain('Q 50 95');
  });
});

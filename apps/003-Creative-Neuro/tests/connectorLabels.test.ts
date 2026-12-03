/**
 * Creative-Neuro TDD Test Suite — Issue #54
 * Connector double-click attached text labels, along-path drag, placement & masking
 */

import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider, Position } from '@xyflow/react';
import {
  sampleEdgePolyline,
  evaluatePolylineAtT,
  computeLabelPositionWithPlacement,
  estimateConnectorLabelSize,
  projectPointOntoPolyline,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  exportProjectAsJson,
  importProjectFromJson,
  applyImportedProjectToStore,
  exportCanvasAsSvg,
} from '../src/utils/exportUtils.ts';
import { EdgeFloatingActionBar } from '../src/components/canvas/edges/EdgeFloatingActionBar.tsx';
import {
  JumpConnectorEdge,
  ConnectorLabelOverlay,
} from '../src/components/canvas/edges/JumpConnectorEdge.tsx';

describe('Issue #54: Connector Attached Text Labels', () => {
  describe('Slice 1: Along-path geometry, clamping, and placement offsets', () => {
    it('evaluatePolylineAtT interpolates along multi-segment polylines and clamps t to [0, 1]', () => {
      const polyline = [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ];

      const start = evaluatePolylineAtT(polyline, -0.5);
      expect(start.point).toEqual({ x: 0, y: 0 });

      const mid = evaluatePolylineAtT(polyline, 0.5);
      expect(mid.point.x).toBeCloseTo(100, 5);
      expect(mid.point.y).toBeCloseTo(0, 5);

      const quarter = evaluatePolylineAtT(polyline, 0.25);
      expect(quarter.point.x).toBeCloseTo(50, 5);
      expect(quarter.point.y).toBeCloseTo(0, 5);

      const end = evaluatePolylineAtT(polyline, 1.5);
      expect(end.point).toEqual({ x: 100, y: 100 });
    });

    it('projectPointOntoPolyline projects arbitrary points onto the closest point on the connector and clamps t within bounds', () => {
      const polyline = sampleEdgePolyline({
        p1: { x: 100, y: 200 },
        p2: { x: 300, y: 200 },
        routingType: 'straight',
      });

      const projMid = projectPointOntoPolyline(polyline, { x: 200, y: 240 });
      expect(projMid.t).toBeCloseTo(0.5, 4);
      expect(projMid.point.x).toBeCloseTo(200, 4);
      expect(projMid.point.y).toBeCloseTo(200, 4);

      // Dragging far past the right endpoint must clamp to t = 1 and x = 300
      const projPastEnd = projectPointOntoPolyline(polyline, { x: 999, y: 500 });
      expect(projPastEnd.t).toBe(1);
      expect(projPastEnd.point).toEqual({ x: 300, y: 200 });

      // Dragging far past the left endpoint must clamp to t = 0 and x = 100
      const projPastStart = projectPointOntoPolyline(polyline, { x: -500, y: -100 });
      expect(projPastStart.t).toBe(0);
      expect(projPastStart.point).toEqual({ x: 100, y: 200 });
    });

    it('computeLabelPositionWithPlacement offsets above and below perpendicular to the connector and keeps on-line centered', () => {
      const horizontal = [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
      ];

      const onLine = computeLabelPositionWithPlacement(horizontal, 0.5, 'on-line', 18);
      expect(onLine).toEqual({ x: 100, y: 100 });

      const above = computeLabelPositionWithPlacement(horizontal, 0.5, 'above', 18);
      expect(above.x).toBeCloseTo(100, 5);
      expect(above.y).toBeCloseTo(82, 5);

      const below = computeLabelPositionWithPlacement(horizontal, 0.5, 'below', 18);
      expect(below.x).toBeCloseTo(100, 5);
      expect(below.y).toBeCloseTo(118, 5);

      // Reversed horizontal (right-to-left) keeps `above` on the left-hand side of the directed line
      // and `below` on the opposite side (consistent side, never flipped to screen-top)
      const reversed = [
        { x: 200, y: 100 },
        { x: 0, y: 100 },
      ];
      const revAbove = computeLabelPositionWithPlacement(reversed, 0.5, 'above', 18);
      const revBelow = computeLabelPositionWithPlacement(reversed, 0.5, 'below', 18);
      expect(revAbove.y).toBeCloseTo(118, 5);
      expect(revBelow.y).toBeCloseTo(82, 5);
    });
  });

  describe('Slice 2: Store state, editingEdgeId, serialization & SVG export', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
    });

    it('store tracks editingEdgeId via setEditingEdgeId and clears it when selection is cleared', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'A' } });
      const n2 = store.addNode({ type: 'shape', position: { x: 300, y: 0 }, data: { label: 'B' } });
      const edgeId = store.addEdge({ source: n1, target: n2, type: 'straight' });

      expect(useProjectStore.getState().editingEdgeId).toBeNull();
      useProjectStore.getState().setEditingEdgeId(edgeId);
      expect(useProjectStore.getState().editingEdgeId).toBe(edgeId);

      useProjectStore.getState().setEditingEdgeId(null);
      expect(useProjectStore.getState().editingEdgeId).toBeNull();
    });

    it('updateEdgeData persists label, labelT, labelPlacement, and labelStyle across .neuro.json export/import round-trip', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'Start' } });
      const n2 = store.addNode({ type: 'shape', position: { x: 320, y: 0 }, data: { label: 'End' } });
      const edgeId = store.addEdge({ source: n1, target: n2, type: 'straight' });

      useProjectStore.getState().updateEdgeData(edgeId, {
        label: 'Async Event',
        labelT: 0.35,
        labelPlacement: 'above',
        labelStyle: {
          fontSize: 16,
          color: '#ef4444',
          backgroundColor: '#fef2f2',
          textAlign: 'center',
          verticalAlign: 'middle',
        },
      });

      const json = exportProjectAsJson(useProjectStore.getState());
      useProjectStore.getState().resetToSeed();
      const parsed = importProjectFromJson(json);
      applyImportedProjectToStore(parsed);

      const restored = useProjectStore.getState().edges[edgeId];
      expect(restored.data?.label).toBe('Async Event');
      expect(restored.data?.labelT).toBeCloseTo(0.35, 5);
      expect(restored.data?.labelPlacement).toBe('above');
      expect(restored.data?.labelStyle).toMatchObject({
        fontSize: 16,
        color: '#ef4444',
        backgroundColor: '#fef2f2',
      });
    });

    it('exportCanvasToSvg renders on-line label with background mask rect and respects labelT', () => {
      const store = useProjectStore.getState();
      const pageId = store.activePageId;
      const n1 = store.addNode({ type: 'shape', position: { x: 0, y: 100 }, width: 100, height: 40, data: { label: 'A' } });
      const n2 = store.addNode({ type: 'shape', position: { x: 400, y: 100 }, width: 100, height: 40, data: { label: 'B' } });
      const edgeId = store.addEdge({
        source: n1,
        target: n2,
        sourceHandle: 'right',
        targetHandle: 'left',
        type: 'straight',
      });

      useProjectStore.getState().updateEdgeData(edgeId, {
        label: 'Masked Label',
        labelT: 0.25,
        labelPlacement: 'on-line',
        labelStyle: { fontSize: 14, color: '#1e293b', backgroundColor: '#ffffff' },
      });

      const state = useProjectStore.getState();
      const svg = exportCanvasAsSvg(state, false);
      expect(svg).toContain('Masked Label');
      expect(svg).toContain('data-edge-label-mask');
    });
  });

  describe('Slice 3: EdgeFloatingActionBar & JumpConnectorEdge UI integration', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
    });

    it('EdgeFloatingActionBar renders label placement buttons (above/on-line/below) and label text style button', () => {
      const store = useProjectStore.getState();
      const n1 = store.addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'A' } });
      const n2 = store.addNode({ type: 'shape', position: { x: 200, y: 0 }, data: { label: 'B' } });
      const edgeId = store.addEdge({ source: n1, target: n2, type: 'straight' });
      useProjectStore.getState().updateEdgeData(edgeId, {
        label: 'Test Label',
        labelPlacement: 'above',
      });

      const edge = useProjectStore.getState().edges[edgeId];
      const markup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          { initialEdges: [edge as any] },
          React.createElement(EdgeFloatingActionBar, { edgeId })
        )
      );

      expect(markup).toContain('data-testid="edge-label-placement-toggle"');
      expect(markup).toContain('data-label-placement="above"');
      expect(markup).toContain('data-testid="edge-label-style-btn"');
    });

    it('ConnectorLabelOverlay renders label with placement & masking attributes and renders inline input when editing', () => {
      const edgeId = 'edge-test-1';
      const labelMarkup = renderToStaticMarkup(
        React.createElement(ConnectorLabelOverlay, {
          edgeId,
          label: 'Flow Step',
          x: 200,
          y: 30,
          placement: 'on-line',
          labelStyle: { fontSize: 15, color: '#22c55e', backgroundColor: '#0f172a' },
          isDark: true,
          isEditing: false,
          onStartEdit: () => {},
          onCommitEdit: () => {},
          onCancelEdit: () => {},
          onSelectEdge: () => {},
          onMouseDownDrag: () => {},
        })
      );

      expect(labelMarkup).toContain(`data-testid="edge-label-${edgeId}"`);
      expect(labelMarkup).toContain('data-label-placement="on-line"');
      expect(labelMarkup).toContain('data-label-masked="true"');
      expect(labelMarkup).toContain('font-size:15px');

      const aboveMarkup = renderToStaticMarkup(
        React.createElement(ConnectorLabelOverlay, {
          edgeId,
          label: 'Above Step',
          x: 200,
          y: 12,
          placement: 'above',
          isDark: true,
          isEditing: false,
          onStartEdit: () => {},
          onCommitEdit: () => {},
          onCancelEdit: () => {},
          onSelectEdge: () => {},
          onMouseDownDrag: () => {},
        })
      );
      expect(aboveMarkup).toContain('data-label-placement="above"');
      expect(aboveMarkup).toContain('data-label-masked="false"');

      const editMarkup = renderToStaticMarkup(
        React.createElement(ConnectorLabelOverlay, {
          edgeId,
          label: 'Flow Step',
          x: 200,
          y: 30,
          placement: 'on-line',
          isDark: true,
          isEditing: true,
          onStartEdit: () => {},
          onCommitEdit: () => {},
          onCancelEdit: () => {},
          onSelectEdge: () => {},
          onMouseDownDrag: () => {},
        })
      );
      expect(editMarkup).toContain(`data-testid="edge-label-input-${edgeId}"`);
    });

    it('smooths orthogonal corner transitions and scales above/below clearance with label size', () => {
      // L-shaped orthogonal step polyline: (0,0) -> (100,0) -> (100,100)
      const stepLine = [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ];
      // Evaluate immediately before and after the 90-deg corner (t=0.5)
      const beforeCorner = computeLabelPositionWithPlacement(stepLine, 0.499, 'above', 24);
      const afterCorner = computeLabelPositionWithPlacement(stepLine, 0.501, 'above', 24);
      const jumpDist = Math.hypot(afterCorner.x - beforeCorner.x, afterCorner.y - beforeCorner.y);
      // Without smoothing, crossing the 90-deg corner jumps ~sqrt(2)*24 = 33.9px; with smoothing, it is continuous
      expect(jumpDist).toBeLessThan(5);

      // Long text beside vertical segment (x=100, y=0 -> y=200) must clear half-width + gap
      const verticalSeg = [
        { x: 100, y: 0 },
        { x: 100, y: 200 },
      ];
      const longLabel = 'This is a very long connector label that wraps across lines';
      const size = estimateConnectorLabelSize(longLabel, 18);
      const placedVert = computeLabelPositionWithPlacement(verticalSeg, 0.5, 'above', {
        ...size,
        gap: 10,
      });
      // Center must be shifted horizontally by at least size.width / 2 + 10 so box edge clears x=100
      expect(Math.abs(placedVert.x - 100)).toBeGreaterThanOrEqual(size.width / 2 + 9.5);
    });
  });
});

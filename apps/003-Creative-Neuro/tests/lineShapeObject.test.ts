import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  snapLineRotationAngle,
  computeLineEndpointDrag,
  getLineArrowPoints,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import LineNode, {
  createLineEndpointDragHandlers,
  createLineRotateDragHandlers,
} from '../src/components/canvas/nodes/LineNode.tsx';
import { SHAPE_OPTIONS, TOOL_ITEMS } from '../src/components/workspace/Toolbar.tsx';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { NodeFloatingActionBar } from '../src/components/canvas/NodeFloatingActionBar.tsx';
import { exportCanvasAsSvg } from '../src/utils/exportUtils.ts';

describe('Issue #68: Line Shape Object', () => {
  describe('Slice 1: Rotation angle snapping with Shift', () => {
    it('snaps to specific angles (0, 30, 45, 60, 90 and quadrant equivalents) when shiftKey is true', () => {
      expect(snapLineRotationAngle(4, true)).toBe(0);
      expect(snapLineRotationAngle(28, true)).toBe(30);
      expect(snapLineRotationAngle(43, true)).toBe(45);
      expect(snapLineRotationAngle(58, true)).toBe(60);
      expect(snapLineRotationAngle(87, true)).toBe(90);
      expect(snapLineRotationAngle(122, true)).toBe(120);
      expect(snapLineRotationAngle(137, true)).toBe(135);
      expect(snapLineRotationAngle(-43, true)).toBe(-45);
      expect(snapLineRotationAngle(-88, true)).toBe(-90);
      expect(snapLineRotationAngle(178, true)).toBe(180);
    });

    it('returns free rounded angle when shiftKey is false', () => {
      expect(snapLineRotationAngle(23.4, false)).toBe(23);
      expect(snapLineRotationAngle(-17.8, false)).toBe(-18);
      expect(snapLineRotationAngle(372, false)).toBe(12);
    });
  });

  describe('Slice 2: Extending line length & Shift direction lock', () => {
    it('locks direction (rotation unchanged) when dragging end handle with shiftKey=true', () => {
      // Line centered at (100, 100), length 100, rotated 45 deg
      const result = computeLineEndpointDrag({
        center: { x: 100, y: 100 },
        length: 100,
        rotationDeg: 45,
        endpoint: 'end',
        delta: { x: 40, y: 10 }, // off-axis drag
        shiftKey: true,
      });

      expect(result.rotationDeg).toBe(45);
      // Projection of (40, 10) onto unit(45 deg) = (40 + 10) / sqrt(2) ~= 35.355
      expect(result.length).toBeCloseTo(100 + 50 / Math.SQRT2, 2);
    });

    it('updates both length and rotation freely when dragging end handle with shiftKey=false', () => {
      // Horizontal line centered at (50, 50), length 100 -> start=(0,50), end=(100,50)
      // Dragging end by (0, 100) -> newEnd=(100, 150), dx=100, dy=100 -> 45 deg, length=100*sqrt(2)
      const result = computeLineEndpointDrag({
        center: { x: 50, y: 50 },
        length: 100,
        rotationDeg: 0,
        endpoint: 'end',
        delta: { x: 0, y: 100 },
        shiftKey: false,
      });

      expect(result.rotationDeg).toBeCloseTo(45, 2);
      expect(result.length).toBeCloseTo(100 * Math.SQRT2, 2);
      expect(result.center.x).toBeCloseTo(50, 2);
      expect(result.center.y).toBeCloseTo(100, 2);
    });

    it('keeps end endpoint anchored when dragging start handle with shiftKey=true and clamps to minLength', () => {
      const result = computeLineEndpointDrag({
        center: { x: 100, y: 50 },
        length: 100,
        rotationDeg: 0,
        endpoint: 'start',
        delta: { x: 200, y: 40 }, // would invert/shrink past minLength
        shiftKey: true,
        minLength: 20,
      });

      expect(result.rotationDeg).toBe(0);
      expect(result.length).toBe(20);
      // End was at x=150, y=50; with length=20, center should be at x=140, y=50
      expect(result.center.x).toBeCloseTo(140, 2);
      expect(result.center.y).toBeCloseTo(50, 2);
    });
  });

  describe('Slice 3: Arrowhead geometry & arrow size scaling', () => {
    it('computes start and end arrowhead polygon points scaled by arrowSize', () => {
      const endSmall = getLineArrowPoints({
        tipX: 160,
        tipY: 16,
        direction: 'end',
        arrowSize: 6,
      });
      const endLarge = getLineArrowPoints({
        tipX: 160,
        tipY: 16,
        direction: 'end',
        arrowSize: 18,
      });
      // Tip is at (160, 16); wings extend backward to tipX - arrowSize
      expect(endSmall).toBe('160,16 154,12.4 154,19.6');
      expect(endLarge).toBe('160,16 142,5.2 142,26.8');

      const startArrow = getLineArrowPoints({
        tipX: 2,
        tipY: 16,
        direction: 'start',
        arrowSize: 10,
      });
      // Tip at (2, 16); wings extend forward to tipX + 10
      expect(startArrow).toBe('2,16 12,10 12,22');
    });
  });

  describe('Slice 4: Store creation & style persistence for standalone line node', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
    });

    it('creates a standalone line node with line defaults via spawnNodeForLastCreatedType and updates line styles', () => {
      useProjectStore.setState({ lastCreatedNodeType: 'line' });
      const nodeId = useProjectStore.getState().spawnNodeForLastCreatedType({ x: 400, y: 300 });

      const created = useProjectStore.getState().nodes[nodeId];
      expect(created).toBeDefined();
      expect(created.type).toBe('line');
      expect(created.data.shapeType).toBeUndefined();
      expect(created.width).toBe(160);
      expect(created.height).toBe(32);
      expect(created.data.backgroundColor).toBe('transparent');
      expect(created.data.borderWidth).toBe(2);
      expect(created.data.label).toBe('');
      expect(created.data.rotation).toBe(0);
      expect(created.data.arrowStart).toBe(false);
      expect(created.data.arrowEnd).toBe(false);
      expect(created.data.arrowSize).toBe(10);

      useProjectStore.getState().updateNodeData(nodeId, {
        rotation: 45,
        borderColor: '#06b6d4',
        borderWidth: 3,
        borderStyle: 'dashed',
        arrowStart: true,
        arrowEnd: true,
        arrowSize: 14,
      });

      const updated = useProjectStore.getState().nodes[nodeId];
      expect(updated.data.rotation).toBe(45);
      expect(updated.data.borderColor).toBe('#06b6d4');
      expect(updated.data.borderWidth).toBe(3);
      expect(updated.data.borderStyle).toBe('dashed');
      expect(updated.data.arrowStart).toBe(true);
      expect(updated.data.arrowEnd).toBe(true);
      expect(updated.data.arrowSize).toBe(14);
    });
  });

  describe('Slice 5: LineNode rendering, Toolbar/Shortcuts, FloatingActionBar & SVG export', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
      useProjectStore.getState().setToolMode('select');
    });

    it('renders standalone LineNode without input/box-ring, with pointer-events-none outer, wide hit-area line, borderColor & marker arrowheads', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(LineNode, {
            id: 'line-1',
            type: 'line',
            selected: true,
            width: 180,
            height: 32,
            data: {
              label: '',
              locked: false,
              style: { borderColor: '#06b6d4' },
              borderWidth: 3,
              borderStyle: 'dashed',
              rotation: 30,
              arrowStart: true,
              arrowEnd: true,
              arrowSize: 14,
            },
          } as any)
        )
      );

      expect(html).not.toContain('<input');
      expect(html).not.toContain('<textarea');
      expect(html).not.toContain('ring-2');
      expect(html).toContain('pointer-events-none');
      expect(html).toContain('stroke="transparent"');
      expect(html).toContain('stroke-width="18"');
      expect(html).toContain('pointer-events-auto');
      expect(html).toContain('stroke="#06b6d4"');
      expect(html).toContain('<marker');
      expect(html).toContain('M 2 2 L 10 6 L 2 10 z');
      expect(html).toContain('marker-start="url(#');
      expect(html).toContain('marker-end="url(#');
      expect(html).toContain('data-testid="line-handle-start"');
      expect(html).toContain('data-testid="line-handle-end"');
      expect(html).toContain('data-testid="line-handle-rotate"');
    });

    it('removes line from SHAPE_OPTIONS, adds Line (L) to TOOL_ITEMS, and handles L shortcut without text-editing on printable keys', () => {
      expect(SHAPE_OPTIONS.some((opt) => (opt.shape as string) === 'line')).toBe(false);
      expect(TOOL_ITEMS.some((item) => item.mode === 'line' && item.shortcut === 'L')).toBe(true);

      const handledL = handleGlobalKeyDown({ key: 'l', preventDefault: () => {} });
      expect(handledL).toBe(true);
      expect(useProjectStore.getState().toolMode).toBe('line');

      const lineId = useProjectStore.getState().addNode({
        type: 'line',
        position: { x: 100, y: 100 },
        width: 160,
        height: 32,
      });
      useProjectStore.getState().setSelectedNodes([lineId]);
      handleGlobalKeyDown({ key: 'a', preventDefault: () => {} });
      expect(useProjectStore.getState().editingNodeId).toBeNull();
    });

    it('hides Shape Switcher, Background Color, and Text Style in NodeFloatingActionBar when selecting a line node', () => {
      const lineId = useProjectStore.getState().addNode({
        type: 'line',
        position: { x: 100, y: 100 },
        width: 160,
        height: 32,
        data: { borderColor: '#f43f5e', arrowEnd: true },
      });
      const barHtml = renderToStaticMarkup(
        React.createElement(NodeFloatingActionBar, { nodeId: lineId })
      );

      expect(barHtml).not.toContain('data-testid="action-switch-shape"');
      expect(barHtml).not.toContain('data-testid="action-style-bg"');
      expect(barHtml).not.toContain('data-testid="action-style-text"');
      expect(barHtml).toContain('data-testid="action-style-stroke"');
      expect(barHtml).toContain('data-testid="action-line-arrows"');
      expect(barHtml).toContain('data-testid="action-line-rotation"');
      expect(barHtml).toContain('data-testid="toggle-node-lock"');
    });

    it('exports a rotated, dashed standalone line node with Connector-style <marker> arrowheads in SVG', () => {
      const id = useProjectStore.getState().addNode({
        type: 'line',
        position: { x: 100, y: 100 },
        width: 160,
        height: 32,
        data: {
          label: '',
          borderColor: '#f43f5e',
          borderWidth: 3,
          borderStyle: 'dashed',
          rotation: 30,
          arrowStart: true,
          arrowEnd: true,
          arrowSize: 12,
        },
      });
      const node = useProjectStore.getState().nodes[id];
      const svg = exportCanvasAsSvg([node], []);
      expect(svg).toContain('<line');
      expect(svg).toContain('stroke="#f43f5e"');
      expect(svg).toContain('stroke-dasharray="6 4"');
      expect(svg).toContain('rotate(30');
      expect(svg).toContain('<marker');
      expect(svg).toContain('M 2 2 L 10 6 L 2 10 z');
      expect(svg).toContain('marker-start="url(#');
      expect(svg).toContain('marker-end="url(#');
      expect(svg).not.toContain('<polygon');
    });
  });

  describe('Slice 6: Atomic undo/redo for line endpoint extension and rotation drag', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
      useProjectStore.temporal.getState().clear();
    });

    it('atomically undoes and redoes line endpoint drag via temporal history', () => {
      const id = useProjectStore.getState().addNode({
        type: 'line',
        position: { x: 100, y: 100 },
        width: 160,
        height: 32,
        data: { label: '', rotation: 0 },
      });
      useProjectStore.temporal.getState().clear();

      const handlers = createLineEndpointDragHandlers({
        id,
        endpoint: 'end',
        startClientX: 260,
        startClientY: 116,
        getZoom: () => 1,
      });
      expect(handlers).not.toBeNull();

      handlers!.onMouseMove({ clientX: 340, clientY: 116, shiftKey: true });
      handlers!.onMouseUp();

      const afterDrag = useProjectStore.getState().nodes[id];
      expect(afterDrag.width).toBe(240);
      expect(useProjectStore.temporal.getState().pastStates.length).toBe(1);

      useProjectStore.temporal.getState().undo();
      const afterUndo = useProjectStore.getState().nodes[id];
      expect(afterUndo.width).toBe(160);
      expect(afterUndo.position).toEqual({ x: 100, y: 100 });
      expect(afterUndo.data.rotation).toBe(0);

      useProjectStore.temporal.getState().redo();
      const afterRedo = useProjectStore.getState().nodes[id];
      expect(afterRedo.width).toBe(240);
    });

    it('atomically undoes and redoes line rotation drag via temporal history', () => {
      const id = useProjectStore.getState().addNode({
        type: 'line',
        position: { x: 100, y: 100 },
        width: 160,
        height: 32,
        data: { label: '', rotation: 0 },
      });
      useProjectStore.temporal.getState().clear();

      const handlers = createLineRotateDragHandlers({
        id,
        centerClientX: 180,
        centerClientY: 116,
      });
      expect(handlers).not.toBeNull();

      // Move to right of center -> atan2(0, 100) + 90 = 90 deg
      handlers!.onMouseMove({ clientX: 280, clientY: 116, shiftKey: false });
      handlers!.onMouseUp();

      expect(useProjectStore.getState().nodes[id].data.rotation).toBe(90);
      expect(useProjectStore.temporal.getState().pastStates.length).toBe(1);

      useProjectStore.temporal.getState().undo();
      expect(useProjectStore.getState().nodes[id].data.rotation).toBe(0);

      useProjectStore.temporal.getState().redo();
      expect(useProjectStore.getState().nodes[id].data.rotation).toBe(90);
    });

    it('does not push a temporal snapshot when mouseup occurs without changes', () => {
      const id = useProjectStore.getState().addNode({
        type: 'line',
        position: { x: 100, y: 100 },
        width: 160,
        height: 32,
        data: { label: '', rotation: 0 },
      });
      useProjectStore.temporal.getState().clear();

      const handlers = createLineRotateDragHandlers({
        id,
        centerClientX: 180,
        centerClientY: 116,
      });
      handlers!.onMouseUp();

      expect(useProjectStore.temporal.getState().pastStates.length).toBe(0);
    });
  });
});

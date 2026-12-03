/**
 * Creative-Neuro TDD Test Suite — Issue #74
 * Unified text size stepper, color picker, and 6-way alignment in Page Floating Action Bar
 */

import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  resolveNodeStyle,
  clampFontSize,
} from '../src/components/canvas/nodes/nodeStyleUtils.ts';
import { NodeFloatingActionBar, TextStylePalette } from '../src/components/canvas/NodeFloatingActionBar.tsx';
import { TextNode } from '../src/components/canvas/nodes/TextNode.tsx';
import { ShapeNode } from '../src/components/canvas/nodes/ShapeNode.tsx';
import { FrameNode } from '../src/components/canvas/nodes/FrameNode.tsx';
import { DiagramNode } from '../src/components/canvas/nodes/DiagramNode.tsx';
import { MindMapContainerBox } from '../src/components/mindmap/MindMapViewportCanvas.tsx';
import type { NeuroNode } from '../src/types/index.ts';

describe('Issue #74: Unified Text Style Contract & Page Floating Action Bar', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
  });

  describe('Slice 1: NodeStyle verticalAlign & clampFontSize', () => {
    it('resolveNodeStyle resolves verticalAlign from top-level or nested style with default fallback', () => {
      expect(
        resolveNodeStyle(undefined, { fontSize: 14, textAlign: 'left' }).verticalAlign
      ).toBe('middle');

      expect(
        resolveNodeStyle(undefined, {
          fontSize: 14,
          textAlign: 'left',
          verticalAlign: 'top',
        }).verticalAlign
      ).toBe('top');

      expect(
        resolveNodeStyle(
          { style: { verticalAlign: 'bottom' } },
          { fontSize: 14, textAlign: 'center', verticalAlign: 'middle' }
        ).verticalAlign
      ).toBe('bottom');

      expect(
        resolveNodeStyle(
          { verticalAlign: 'top', style: { verticalAlign: 'bottom' } },
          { fontSize: 14, textAlign: 'center' }
        ).verticalAlign
      ).toBe('top');
    });

    it('clampFontSize clamps numeric font sizes to the 10~72px range', () => {
      expect(clampFontSize(4)).toBe(10);
      expect(clampFontSize(10)).toBe(10);
      expect(clampFontSize(22)).toBe(22);
      expect(clampFontSize(72)).toBe(72);
      expect(clampFontSize(120)).toBe(72);
      expect(clampFontSize(Number.NaN, 14)).toBe(14);
    });

    it('store updateNodeData persists fontSize, color, textAlign, and verticalAlign across all text-bearing Page node types', () => {
      const store = useProjectStore.getState();
      const textId = store.addNode({ type: 'text', position: { x: 0, y: 0 }, data: { label: 'T' } });
      const shapeId = store.addNode({ type: 'shape', position: { x: 100, y: 0 }, data: { label: 'S' } });
      const frameId = store.addNode({ type: 'frame', position: { x: 200, y: 0 }, data: { label: 'F', title: 'F' } });
      const mindmapId = store.addNode({ type: 'mindmap', position: { x: 300, y: 0 }, data: { label: 'M', title: 'M' } });
      const diagramId = store.addNode({ type: 'diagram', position: { x: 400, y: 0 }, data: { label: 'D', title: 'D' } });

      const patch = {
        fontSize: 20,
        color: '#12ab34',
        textAlign: 'right' as const,
        verticalAlign: 'bottom' as const,
      };

      for (const id of [textId, shapeId, frameId, mindmapId, diagramId]) {
        useProjectStore.getState().updateNodeData(id, patch);
        const updated = useProjectStore.getState().nodes[id].data;
        expect(updated.fontSize).toBe(20);
        expect(updated.color).toBe('#12ab34');
        expect(updated.textAlign).toBe('right');
        expect(updated.verticalAlign).toBe('bottom');
      }
    });
  });

  describe('Slice 2: Page Floating Action Bar text controls', () => {
    it('renders S/M/L/XL presets, -/+ stepper, 10~72px numeric input, custom color picker, and 6-way alignment', () => {
      const markup = renderToStaticMarkup(
        React.createElement(TextStylePalette, {
          color: '#3b82f6',
          fontSize: 16,
          textAlign: 'center',
          verticalAlign: 'middle',
          isDark: true,
          onApplyStyle: () => {},
          onClose: () => {},
        })
      );

      expect(markup).toContain('data-testid="style-text-palette"');
      expect(markup).toContain('data-testid="text-color-custom"');
      expect(markup).toContain('type="color"');
      expect(markup).toContain('data-testid="font-size-12"');
      expect(markup).toContain('data-testid="font-size-14"');
      expect(markup).toContain('data-testid="font-size-18"');
      expect(markup).toContain('data-testid="font-size-24"');
      expect(markup).toContain('data-testid="font-size-decrease"');
      expect(markup).toContain('data-testid="font-size-increase"');
      expect(markup).toContain('data-testid="font-size-input"');
      expect(markup).toContain('min="10"');
      expect(markup).toContain('max="72"');
      expect(markup).toContain('data-testid="text-align-left"');
      expect(markup).toContain('data-testid="text-align-center"');
      expect(markup).toContain('data-testid="text-align-right"');
      expect(markup).toContain('data-testid="vertical-align-top"');
      expect(markup).toContain('data-testid="vertical-align-middle"');
      expect(markup).toContain('data-testid="vertical-align-bottom"');
    });
  });

  describe('Slice 3: All 5 text-bearing Page elements honor fontSize, color, textAlign, and verticalAlign', () => {
    const styleData = {
      label: 'Styled Label',
      title: 'Styled Title',
      fontSize: 22,
      color: '#12ab34',
      textAlign: 'right' as const,
      verticalAlign: 'bottom' as const,
    };

    const makeNodeProps = (id: string, type: string, extraData: Record<string, unknown> = {}) => ({
      id,
      type,
      data: { ...styleData, ...extraData },
      selected: false,
      isConnectable: true,
      zIndex: 1,
      positionAbsoluteX: 0,
      positionAbsoluteY: 0,
      dragging: false,
      deletable: true,
      selectable: true,
      draggable: true,
      width: 240,
      height: 120,
    });

    it('TextNode honors fontSize, color, textAlign, and verticalAlign', () => {
      const markup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(TextNode, makeNodeProps('t1', 'text') as any)
        )
      );
      expect(markup).toContain('font-size:22px');
      expect(markup).toContain('color:#12ab34');
      expect(markup).toContain('text-align:right');
      expect(markup).toContain('justify-content:flex-end');
    });

    it('ShapeNode honors fontSize, color, textAlign, and verticalAlign', () => {
      const markup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(ShapeNode, makeNodeProps('s1', 'shape') as any)
        )
      );
      expect(markup).toContain('font-size:22px');
      expect(markup).toContain('color:#12ab34');
      expect(markup).toContain('text-align:right');
      expect(markup).toContain('align-items:flex-end');
    });

    it('FrameNode title honors fontSize, color, textAlign, and verticalAlign', () => {
      const markup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(FrameNode, makeNodeProps('f1', 'frame') as any)
        )
      );
      expect(markup).toContain('font-size:22px');
      expect(markup).toContain('color:#12ab34');
      expect(markup).toContain('text-align:right');
      expect(markup).toContain('align-items:flex-end');
    });

    it('MindMap outer title (MindMapContainerBox) honors fontSize, color, textAlign, and verticalAlign', () => {
      const mmNode: NeuroNode = {
        id: 'mm1',
        type: 'mindmap',
        position: { x: 0, y: 0 },
        width: 480,
        height: 300,
        data: { ...styleData },
      };
      const markup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(MindMapContainerBox, {
            node: mmNode,
            mindmapPath: ['mm1'],
            isOuterSelected: false,
            isDark: true,
            onResizeMouseDown: () => {},
          })
        )
      );
      expect(markup).toContain('font-size:22px');
      expect(markup).toContain('color:#12ab34');
      expect(markup).toContain('text-align:right');
      expect(markup).toContain('align-items:flex-end');
    });

    it('DiagramNode outer title honors fontSize, color, textAlign, and verticalAlign', () => {
      const markup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(
            DiagramNode,
            makeNodeProps('d1', 'diagram', {
              mermaidCode: 'flowchart TD\n  A --> B',
            }) as any
          )
        )
      );
      expect(markup).toContain('font-size:22px');
      expect(markup).toContain('color:#12ab34');
      expect(markup).toContain('text-align:right');
      expect(markup).toContain('align-items:flex-end');
    });
  });
});

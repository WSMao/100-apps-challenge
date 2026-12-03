/**
 * Creative-Neuro TDD Test Suite — Issue #76
 * Unify MindMap inner Floating Action Bar with full text styling (size, color, 6-way align)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';
import {
  MindMapViewportCanvas,
  buildMindMapInnerTextStylePatch,
} from '../src/components/mindmap/MindMapViewportCanvas.tsx';
import { TextStylePalette } from '../src/components/canvas/NodeFloatingActionBar.tsx';

describe('Issue #76: MindMap Inner Floating Action Bar & Text Styling', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
  });

  describe('Slice 1: MindMapBoundary titleStyle & inner node text style persistence', () => {
    it('updateMindMapBoundary persists, merges, and clamps fontSize, color, textAlign, and verticalAlign in titleStyle', () => {
      const store = useProjectStore.getState();
      const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
      const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
      const child1 = useProjectStore.getState().addMindMapChild([mmId], rootId)!;
      const child2 = useProjectStore.getState().addMindMapChild([mmId], rootId)!;
      const bndId = useProjectStore
        .getState()
        .addMindMapBoundary([mmId], [child1, child2], 'Group B')!;

      useProjectStore.getState().updateMindMapBoundary([mmId], bndId, {
        titleStyle: {
          backgroundColor: '#1e293b',
          color: '#06b6d4',
          fontSize: 22,
          textAlign: 'right',
          verticalAlign: 'bottom',
        },
      });

      const bnd = useProjectStore
        .getState()
        .nodes[mmId].data.mindmap!.boundaries.find((b) => b.id === bndId)!;

      expect(bnd.titleStyle?.backgroundColor).toBe('#1e293b');
      expect(bnd.titleStyle?.color).toBe('#06b6d4');
      expect(bnd.titleStyle?.fontSize).toBe(22);
      expect(bnd.titleStyle?.textAlign).toBe('right');
      expect(bnd.titleStyle?.verticalAlign).toBe('bottom');

      // Clamps out-of-range fontSize to 10~72px and preserves existing titleStyle fields
      useProjectStore.getState().updateMindMapBoundary([mmId], bndId, {
        titleStyle: { fontSize: 120 },
      });
      const bndAfter = useProjectStore
        .getState()
        .nodes[mmId].data.mindmap!.boundaries.find((b) => b.id === bndId)!;
      expect(bndAfter.titleStyle?.fontSize).toBe(72);
      expect(bndAfter.titleStyle?.color).toBe('#06b6d4');
      expect(bndAfter.titleStyle?.textAlign).toBe('right');
      expect(bndAfter.titleStyle?.verticalAlign).toBe('bottom');
    });
  });

  describe('Slice 2: MindMap inner Floating Action Bar exposes unified Text Style trigger for Text, Shape, and SummaryNode', () => {
    it('renders mindmap-inner-style-text trigger alongside theme swatches and removes legacy A-/A+ buttons', () => {
      const store = useProjectStore.getState();
      const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
      store.setMindMapMode([mmId], 'editing');
      const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
      const textId = store.addMindMapInnerNode([mmId], {
        type: 'text',
        position: { x: 200, y: 120 },
        width: 160,
        height: 60,
        data: { label: 'Inner Text', color: '#10b981', fontSize: 18 },
      })!;
      const s1 = store.addMindMapChild([mmId], rootId, 'S1')!;
      const s2 = store.addMindMapChild([mmId], rootId, 'S2')!;
      const sumId = store.addMindMapSummary([mmId], [s1, s2], 'Summary')!;
      const sumNodeId = useProjectStore
        .getState()
        .nodes[mmId].data.mindmap!.summaries.find((s) => s.id === sumId)!.summaryNodeId!;

      for (const targetId of [textId, rootId, sumNodeId]) {
        const mmNode = useProjectStore.getState().nodes[mmId];
        const markup = renderToStaticMarkup(
          React.createElement(
            ReactFlowProvider,
            null,
            React.createElement(MindMapViewportCanvas, {
              mindmapPath: [mmId],
              doc: mmNode.data.mindmap!,
              frameWidth: 520,
              frameHeight: 340,
              isDark: true,
              activeSelection: {
                mindmapPath: [mmId],
                nodeIds: [targetId],
                edgeIds: [],
                summaryIds: [],
                boundaryIds: [],
                editingItemId: null,
              },
            })
          )
        );
        expect(markup).toContain(`mindmap-inner-actionbar-${mmId}`);
        expect(markup).toContain('title="Style:');
        expect(markup).toContain('data-testid="mindmap-inner-style-text"');
        expect(markup).not.toContain('title="Decrease Font Size"');
        expect(markup).not.toContain('title="Increase Font Size"');
      }

      const patch = buildMindMapInnerTextStylePatch(['backgroundColor'], {
        color: '#f43f5e',
        fontSize: 90,
        textAlign: 'right',
        verticalAlign: 'bottom',
      });
      expect(patch.fontSize).toBe(72);
      expect(patch.color).toBe('#f43f5e');
      expect(patch.textAlign).toBe('right');
      expect(patch.verticalAlign).toBe('bottom');
      expect(patch.mindMapStyleOverrides).toEqual(['backgroundColor', 'color']);
    });
  });

  describe('Slice 3: TextStylePalette embedded mode for Boundary Title Style', () => {
    it('renders embedded TextStylePalette without absolute popover positioning', () => {
      const markup = renderToStaticMarkup(
        React.createElement(TextStylePalette, {
          color: '#06b6d4',
          fontSize: 18,
          textAlign: 'center',
          verticalAlign: 'bottom',
          isDark: true,
          embedded: true,
          onApplyStyle: () => {},
          onClose: () => {},
        })
      );
      expect(markup).toContain('data-testid="style-text-palette"');
      expect(markup).not.toContain('absolute top-full');
      expect(markup).toContain('data-testid="font-size-input"');
      expect(markup).toContain('data-testid="text-color-custom"');
      expect(markup).toContain('data-testid="vertical-align-bottom"');
    });
  });

  describe('Slice 4: Inner Text, Shape, SummaryNode, and Boundary title display & inline edit styles', () => {
    it('applies fontSize, color, textAlign, and verticalAlign to display and inline edit states of Text, Shape, and SummaryNode', () => {
      const store = useProjectStore.getState();
      const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
      store.setMindMapMode([mmId], 'editing');
      const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
      const textId = store.addMindMapInnerNode([mmId], {
        type: 'text',
        position: { x: 200, y: 120 },
        width: 180,
        height: 80,
        data: { label: 'Styled Text' },
      })!;
      const s1 = store.addMindMapChild([mmId], rootId, 'S1')!;
      const s2 = store.addMindMapChild([mmId], rootId, 'S2')!;
      const sumId = store.addMindMapSummary([mmId], [s1, s2], 'Styled Summary')!;
      const sumNodeId = useProjectStore
        .getState()
        .nodes[mmId].data.mindmap!.summaries.find((s) => s.id === sumId)!.summaryNodeId!;

      for (const targetId of [textId, rootId, sumNodeId]) {
        useProjectStore.getState().updateMindMapInnerNode([mmId], targetId, {
          data: {
            fontSize: 24,
            color: '#f43f5e',
            textAlign: 'right',
            verticalAlign: 'bottom',
          },
        });
      }

      const mmNode = useProjectStore.getState().nodes[mmId];
      for (const targetId of [textId, rootId, sumNodeId]) {
        // Display state
        const displayMarkup = renderToStaticMarkup(
          React.createElement(
            ReactFlowProvider,
            null,
            React.createElement(MindMapViewportCanvas, {
              mindmapPath: [mmId],
              doc: mmNode.data.mindmap!,
              frameWidth: 520,
              frameHeight: 340,
              isDark: true,
            })
          )
        );
        expect(displayMarkup).toContain('font-size:24px');
        expect(displayMarkup).toContain('color:#f43f5e');
        expect(displayMarkup).toContain('text-align:right');
        expect(displayMarkup).toContain('align-items:flex-end');

        // Inline edit state
        const editMarkup = renderToStaticMarkup(
          React.createElement(
            ReactFlowProvider,
            null,
            React.createElement(MindMapViewportCanvas, {
              mindmapPath: [mmId],
              doc: mmNode.data.mindmap!,
              frameWidth: 520,
              frameHeight: 340,
              isDark: true,
              activeSelection: {
                mindmapPath: [mmId],
                nodeIds: [targetId],
                edgeIds: [],
                summaryIds: [],
                boundaryIds: [],
                editingItemId: targetId,
              },
            })
          )
        );
        const inputMatch = editMarkup.match(
          new RegExp(`<input[^>]*data-testid="mindmap-inner-edit-input-${targetId}"[^>]*>`)
        );
        expect(inputMatch).toBeTruthy();
        expect(inputMatch![0]).toContain('font-size:24px');
        expect(inputMatch![0]).toContain('color:#f43f5e');
        expect(inputMatch![0]).toContain('text-align:right');
      }
    });

    it('applies fontSize, color, textAlign, and verticalAlign to Boundary title display and inline edit states', () => {
      const store = useProjectStore.getState();
      const mmId = store.addNode(createStandaloneMindMapPayload({ x: 80, y: 80 }, false));
      store.setMindMapMode([mmId], 'editing');
      const rootId = useProjectStore.getState().nodes[mmId].data.mindmap!.mainRootId!;
      const s1 = store.addMindMapChild([mmId], rootId, 'S1')!;
      const s2 = store.addMindMapChild([mmId], rootId, 'S2')!;
      const bndId = store.addMindMapBoundary([mmId], [s1, s2], 'Boundary Title')!;
      store.updateMindMapBoundary([mmId], bndId, {
        titleStyle: {
          backgroundColor: '#1e293b',
          color: '#10b981',
          fontSize: 20,
          textAlign: 'center',
          verticalAlign: 'top',
        },
      });

      const mmNode = useProjectStore.getState().nodes[mmId];
      const displayMarkup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(MindMapViewportCanvas, {
            mindmapPath: [mmId],
            doc: mmNode.data.mindmap!,
            frameWidth: 520,
            frameHeight: 340,
            isDark: true,
          })
        )
      );
      const spanMatch = displayMarkup.match(
        new RegExp(`<span[^>]*data-testid="mindmap-boundary-title-${bndId}"[^>]*>`)
      );
      expect(spanMatch).toBeTruthy();
      expect(spanMatch![0]).toContain('font-size:20px');
      expect(spanMatch![0]).toContain('color:#10b981');
      expect(spanMatch![0]).toContain('text-align:center');
      expect(displayMarkup).toContain('align-items:flex-start');

      const editMarkup = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(MindMapViewportCanvas, {
            mindmapPath: [mmId],
            doc: mmNode.data.mindmap!,
            frameWidth: 520,
            frameHeight: 340,
            isDark: true,
            activeSelection: {
              mindmapPath: [mmId],
              nodeIds: [],
              edgeIds: [],
              summaryIds: [],
              boundaryIds: [bndId],
              editingItemId: bndId,
            },
          })
        )
      );
      const bndInputMatch = editMarkup.match(
        new RegExp(`<input[^>]*data-testid="mindmap-boundary-title-input-${bndId}"[^>]*>`)
      );
      expect(bndInputMatch).toBeTruthy();
      expect(bndInputMatch![0]).toContain('font-size:20px');
      expect(bndInputMatch![0]).toContain('color:#10b981');
      expect(bndInputMatch![0]).toContain('text-align:center');
    });
  });
});

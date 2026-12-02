import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';
import {
  handleGlobalKeyDown,
  subscribeMindMapTool,
} from '../src/components/workspace/ShortcutsHandler.tsx';
import { CONNECTOR_OPTIONS } from '../src/components/workspace/Toolbar.tsx';
import { MINDMAP_SHAPE_OPTIONS } from '../src/components/mindmap/MindMapInnerItems.tsx';
import {
  MindMapViewportContextMenu,
  applyMindMapToolShortcut,
} from '../src/components/mindmap/MindMapViewportCanvas.tsx';

function createTestMindMapId(): string {
  const store = useProjectStore.getState();
  const payload = createStandaloneMindMapPayload({ x: 180, y: 140 }, false);
  return store.addNode(payload);
}

describe('Issue #77: MindMap Shortcuts (V/R/T/C/I/D/M), C Cycling, and Context Menu Hover Sub-menus', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.getState().setFocusedMindMapId(null);
    useProjectStore.getState().setActiveMindMapSelection(null);
    useProjectStore.getState().setToolMode('select');
    useProjectStore.getState().setToolFeedback(null);
  });

  describe('Slice 1: MindMap V/R/T/C/I/D/M tool shortcuts in Direct Editing & Focus Mode', () => {
    it('dispatches all V/R/T/C/I/D/M inner tools when outer MindMap in editing mode is selected', () => {
      const mmId = createTestMindMapId();
      const store = useProjectStore.getState();
      store.setMindMapMode([mmId], 'editing');
      store.setSelectedNodes([mmId]);

      const dispatched: Array<{ mindmapId: string; tool: string }> = [];
      const unsub = subscribeMindMapTool((detail) => dispatched.push(detail));

      try {
        const expected: Array<[string, string]> = [
          ['v', 'select'],
          ['r', 'shape'],
          ['t', 'text'],
          ['c', 'connect'],
          ['i', 'image'],
          ['d', 'diagram'],
          ['m', 'mindmap'],
        ];

        for (const [key, expectedTool] of expected) {
          const handled = handleGlobalKeyDown({ key, preventDefault: () => {} });
          expect(handled).toBe(true);
          expect(dispatched[dispatched.length - 1]).toEqual({
            mindmapId: mmId,
            tool: expectedTool,
          });
        }

        // Page toolMode should remain 'select'
        expect(useProjectStore.getState().toolMode).toBe('select');
      } finally {
        unsub();
      }
    });

    it('dispatches V/R/T/C/I/D/M in Focus Mode when no inner node is selected', () => {
      const mmId = createTestMindMapId();
      const store = useProjectStore.getState();
      store.setMindMapMode([mmId], 'editing');
      store.setFocusedMindMapId(mmId, [mmId]);
      store.setActiveMindMapSelection(null);

      const dispatched: Array<{ mindmapId: string; tool: string }> = [];
      const unsub = subscribeMindMapTool((detail) => dispatched.push(detail));

      try {
        for (const [key, expectedTool] of [
          ['r', 'shape'],
          ['t', 'text'],
          ['i', 'image'],
          ['d', 'diagram'],
          ['m', 'mindmap'],
          ['c', 'connect'],
          ['v', 'select'],
        ] as const) {
          const handled = handleGlobalKeyDown({ key, preventDefault: () => {} });
          expect(handled).toBe(true);
          expect(dispatched[dispatched.length - 1]).toEqual({
            mindmapId: mmId,
            tool: expectedTool,
          });
        }
      } finally {
        unsub();
      }
    });

    it('preserves Direct Type-to-Edit when a single inner node is selected (not editing)', () => {
      const mmId = createTestMindMapId();
      const store = useProjectStore.getState();
      store.setMindMapMode([mmId], 'editing');
      const mmDoc = useProjectStore.getState().nodes[mmId].data.mindmap!;
      const rootId = mmDoc.mainRootId || mmDoc.nodes[0].id;

      store.setActiveMindMapSelection({
        mindmapPath: [mmId],
        nodeIds: [rootId],
        edgeIds: [],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });

      const dispatched: Array<{ mindmapId: string; tool: string }> = [];
      const unsub = subscribeMindMapTool((detail) => dispatched.push(detail));

      try {
        const handled = handleGlobalKeyDown({ key: 'r', preventDefault: () => {} });
        expect(handled).toBe(true);
        expect(dispatched).toHaveLength(0);
        expect(useProjectStore.getState().activeMindMapSelection?.editingItemId).toBe(rootId);
        expect(useProjectStore.getState().activeMindMapSelection?.editingInitialValue).toBe('r');
      } finally {
        unsub();
      }
    });
  });

  describe('Slice 2: MindMap C-key Connector cycling (Step -> Line -> Curve -> Step)', () => {
    it('enters connect mode on first C without cycling, then cycles smoothstep -> straight -> bezier -> smoothstep with feedback', () => {
      let state = { tool: 'select' as const, connectorType: 'smoothstep' as const };

      // First C enters connect mode without cycling
      const first = applyMindMapToolShortcut(state, 'connect');
      expect(first.tool).toBe('connect');
      expect(first.connectorType).toBe('smoothstep');
      expect(first.cycledConnectorType).toBeNull();
      state = { tool: first.tool, connectorType: first.connectorType };

      // Second C cycles Step -> Line (straight)
      const second = applyMindMapToolShortcut(state, 'connect');
      expect(second.tool).toBe('connect');
      expect(second.connectorType).toBe('straight');
      expect(second.cycledConnectorType).toBe('straight');
      expect(second.feedbackLabel).toBe('Line');
      state = { tool: second.tool, connectorType: second.connectorType };

      // Third C cycles Line -> Curve (bezier)
      const third = applyMindMapToolShortcut(state, 'connect');
      expect(third.connectorType).toBe('bezier');
      expect(third.cycledConnectorType).toBe('bezier');
      expect(third.feedbackLabel).toBe('Curve');
      state = { tool: third.tool, connectorType: third.connectorType };

      // Fourth C cycles Curve -> Step (smoothstep)
      const fourth = applyMindMapToolShortcut(state, 'connect');
      expect(fourth.connectorType).toBe('smoothstep');
      expect(fourth.cycledConnectorType).toBe('smoothstep');
      expect(fourth.feedbackLabel).toBe('Step');
    });
  });

  describe('Slice 3: MindMap Context Menu hover sub-menus for Shape and Connector', () => {
    it('does not render Shape or Connector sub-menus when neither item is hovered', () => {
      const html = renderToStaticMarkup(
        React.createElement(MindMapViewportContextMenu, {
          mode: 'editing',
          x: 120,
          y: 120,
          innerTool: 'select',
          selectedInnerShape: 'rounded',
          selectedConnectorType: 'smoothstep',
          menuItems: ['select', 'text', 'shape', 'connect', 'image', 'diagram', 'mindmap'],
          isDark: true,
          hoveredSubMenuOverride: null,
          onSelectTool: () => {},
          onSelectShape: () => {},
          onSelectConnector: () => {},
          onAction: () => {},
        })
      );

      expect(html).toContain('data-testid="mindmap-viewport-context-menu"');
      expect(html).not.toContain('data-testid="mindmap-vp-ctx-shape-submenu"');
      expect(html).not.toContain('data-testid="mindmap-vp-ctx-connector-submenu"');
    });

    it('opens Shape sub-menu with all MINDMAP_SHAPE_OPTIONS when Shape item is hovered', () => {
      const html = renderToStaticMarkup(
        React.createElement(MindMapViewportContextMenu, {
          mode: 'editing',
          x: 120,
          y: 120,
          innerTool: 'select',
          selectedInnerShape: 'diamond',
          selectedConnectorType: 'smoothstep',
          menuItems: ['select', 'text', 'shape', 'connect', 'image', 'diagram', 'mindmap'],
          isDark: true,
          hoveredSubMenuOverride: 'shape',
          onSelectTool: () => {},
          onSelectShape: () => {},
          onSelectConnector: () => {},
          onAction: () => {},
        })
      );

      expect(html).toContain('data-testid="mindmap-vp-ctx-shape-submenu"');
      expect(html).not.toContain('data-testid="mindmap-vp-ctx-connector-submenu"');
      for (const opt of MINDMAP_SHAPE_OPTIONS) {
        expect(html).toContain(`data-testid="mindmap-vp-ctx-shape-option-${opt.shape}"`);
      }
    });

    it('opens Connector sub-menu with all CONNECTOR_OPTIONS when Connector item is hovered', () => {
      const html = renderToStaticMarkup(
        React.createElement(MindMapViewportContextMenu, {
          mode: 'editing',
          x: 120,
          y: 120,
          innerTool: 'connect',
          selectedInnerShape: 'rounded',
          selectedConnectorType: 'straight',
          menuItems: ['select', 'text', 'shape', 'connect', 'image', 'diagram', 'mindmap'],
          isDark: true,
          hoveredSubMenuOverride: 'connector',
          onSelectTool: () => {},
          onSelectShape: () => {},
          onSelectConnector: () => {},
          onAction: () => {},
        })
      );

      expect(html).toContain('data-testid="mindmap-vp-ctx-connector-submenu"');
      expect(html).not.toContain('data-testid="mindmap-vp-ctx-shape-submenu"');
      for (const opt of CONNECTOR_OPTIONS) {
        expect(html).toContain(`data-testid="mindmap-vp-ctx-connector-option-${opt.type}"`);
      }
    });
  });
});

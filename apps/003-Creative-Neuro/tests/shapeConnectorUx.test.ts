import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { Toolbar, SHAPE_OPTIONS, CONNECTOR_OPTIONS } from '../src/components/workspace/Toolbar.tsx';
import {
  ContextMenu,
  applyContextShapeSelection,
  applyContextConnectorSelection,
} from '../src/components/canvas/ContextMenu.tsx';

describe('Issue #75: Page Shape & Connector UX', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.getState().setToolMode('select');
    useProjectStore.getState().setDefaultEdgeRoutingType('smoothstep');
  });

  describe('Slice 1: C-key Connector cycling (Step -> Line -> Curve -> Step)', () => {
    it('switches to connect mode on first C press without cycling, then cycles smoothstep -> straight -> bezier -> smoothstep with feedback', () => {
      expect(useProjectStore.getState().toolMode).toBe('select');
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('smoothstep');

      // First C enters connect mode without cycling
      const first = handleGlobalKeyDown({ key: 'c', preventDefault: () => {} });
      expect(first).toBe(true);
      expect(useProjectStore.getState().toolMode).toBe('connect');
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('smoothstep');

      // Second C cycles Step (smoothstep) -> Line (straight)
      const second = handleGlobalKeyDown({ key: 'c', preventDefault: () => {} });
      expect(second).toBe(true);
      expect(useProjectStore.getState().toolMode).toBe('connect');
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('straight');
      expect((useProjectStore.getState() as any).toolFeedback?.message).toContain('Line');

      // Third C cycles Line (straight) -> Curve (bezier)
      const third = handleGlobalKeyDown({ key: 'c', preventDefault: () => {} });
      expect(third).toBe(true);
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('bezier');
      expect((useProjectStore.getState() as any).toolFeedback?.message).toContain('Curve');

      // Fourth C cycles Curve (bezier) -> Step (smoothstep)
      const fourth = handleGlobalKeyDown({ key: 'c', preventDefault: () => {} });
      expect(fourth).toBe(true);
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('smoothstep');
      expect((useProjectStore.getState() as any).toolFeedback?.message).toContain('Step');
    });
  });

  describe('Slice 2: Toolbar Shape sub-menu without + buttons & synced active shape', () => {
    it('renders Shape sub-menu items without per-item + insert buttons and reflects activeShapeType', () => {
      const html = renderToStaticMarkup(
        React.createElement(Toolbar, { initialOpenMenu: 'shape', activeShapeType: 'diamond' })
      );

      expect(html).toContain('data-testid="shape-sub-selector"');
      expect(html).toContain('data-active-shape="diamond"');
      for (const opt of SHAPE_OPTIONS) {
        expect(html).toContain(`data-testid="shape-option-${opt.shape}"`);
        expect(html).not.toContain(`data-testid="insert-shape-${opt.shape}"`);
      }
    });
  });

  describe('Slice 3: ContextMenu R/C empty-canvas sub-menus & non-spawning selection', () => {
    it('shows Shape sub-menu above Canvas Actions when empty canvas is right-clicked in shape mode', () => {
      const html = renderToStaticMarkup(
        React.createElement(ContextMenu, {
          x: 100,
          y: 100,
          flowX: 200,
          flowY: 200,
          targetNodeId: null,
          onClose: () => {},
          toolModeOverride: 'shape',
        } as any)
      );

      const shapeMenuIdx = html.indexOf('data-testid="context-shape-submenu"');
      const canvasActionsIdx = html.indexOf('Canvas Actions');
      expect(shapeMenuIdx).toBeGreaterThan(-1);
      expect(canvasActionsIdx).toBeGreaterThan(shapeMenuIdx);
      expect(html).not.toContain('data-testid="context-connector-submenu"');
      for (const opt of SHAPE_OPTIONS) {
        expect(html).toContain(`data-testid="context-shape-option-${opt.shape}"`);
      }
    });

    it('shows Connector sub-menu above Canvas Actions when empty canvas is right-clicked in connect mode', () => {
      const html = renderToStaticMarkup(
        React.createElement(ContextMenu, {
          x: 100,
          y: 100,
          flowX: 200,
          flowY: 200,
          targetNodeId: null,
          onClose: () => {},
          toolModeOverride: 'connect',
        } as any)
      );

      const connMenuIdx = html.indexOf('data-testid="context-connector-submenu"');
      const canvasActionsIdx = html.indexOf('Canvas Actions');
      expect(connMenuIdx).toBeGreaterThan(-1);
      expect(canvasActionsIdx).toBeGreaterThan(connMenuIdx);
      expect(html).not.toContain('data-testid="context-shape-submenu"');
      for (const opt of CONNECTOR_OPTIONS) {
        expect(html).toContain(`data-testid="context-connector-option-${opt.type}"`);
      }
    });

    it('does not show Shape or Connector sub-menus in select mode', () => {
      const html = renderToStaticMarkup(
        React.createElement(ContextMenu, {
          x: 100,
          y: 100,
          flowX: 200,
          flowY: 200,
          targetNodeId: null,
          onClose: () => {},
          toolModeOverride: 'select',
        } as any)
      );

      expect(html).toContain('Canvas Actions');
      expect(html).not.toContain('data-testid="context-shape-submenu"');
      expect(html).not.toContain('data-testid="context-connector-submenu"');
    });

    it('retains object actions without Shape/Connector sub-menus when right-clicking an existing node', () => {
      const state = useProjectStore.getState();
      const firstNodeId = Object.keys(state.nodes)[0];
      expect(firstNodeId).toBeTruthy();

      const html = renderToStaticMarkup(
        React.createElement(ContextMenu, {
          x: 100,
          y: 100,
          flowX: 200,
          flowY: 200,
          targetNodeId: firstNodeId,
          onClose: () => {},
          toolModeOverride: 'shape',
        } as any)
      );

      expect(html).toContain('data-testid="context-delete-node"');
      expect(html).not.toContain('data-testid="context-shape-submenu"');
      expect(html).not.toContain('data-testid="context-connector-submenu"');
    });

    it('switches active shape or connector subtype and closes menu without spawning any node', () => {
      const initialNodeCount = Object.keys(useProjectStore.getState().nodes).length;
      let closedCount = 0;

      useProjectStore.getState().setToolMode('shape');
      applyContextShapeSelection('hexagon', () => {
        closedCount += 1;
      });
      expect(useProjectStore.getState().lastCreatedShapeType).toBe('hexagon');
      expect(useProjectStore.getState().toolMode).toBe('shape');
      expect(closedCount).toBe(1);
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialNodeCount);

      useProjectStore.getState().setToolMode('connect');
      applyContextConnectorSelection('bezier', () => {
        closedCount += 1;
      });
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('bezier');
      expect(useProjectStore.getState().toolMode).toBe('connect');
      expect(closedCount).toBe(2);
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialNodeCount);
    });
  });
});

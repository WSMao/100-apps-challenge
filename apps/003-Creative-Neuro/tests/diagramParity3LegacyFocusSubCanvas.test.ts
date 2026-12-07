/**
 * #94 (d): requirements DG-04 / DG-06 as behaviour tests (they used to grep the source text of
 * FocusDiagramModal.tsx). The legacy Focus sub-canvas is rendered for real; the only stub is the
 * third-party `ReactFlow` component, which records the props it is mounted with (OP-01..OP-03).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const captured: { props: Record<string, any> | null } = vi.hoisted(() => ({ props: null }));

vi.mock('react/jsx-dev-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxDevRuntime(await importOriginal<any>())
);
vi.mock('react/jsx-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxRuntime(await importOriginal<any>())
);
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>();
  const React = await import('react');
  const Recording = (props: any) => {
    captured.props = props;
    return React.createElement(actual.ReactFlow as any, props);
  };
  return { ...actual, ReactFlow: Recording };
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PanOnScrollMode, ReactFlowProvider, SelectionMode } from '@xyflow/react';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  FocusDiagramModal,
  SPACING_PRESETS,
} from '../src/components/editor/FocusDiagramModal.tsx';
import { EdgeFloatingActionBar } from '../src/components/canvas/edges/EdgeFloatingActionBar.tsx';
import { mouseEvent, recorded } from './helpers/gestureHarness.ts';

function focusLegacyMindMapDiagram(): string {
  const s = useProjectStore.getState();
  const id = s.addNode({
    type: 'diagram',
    position: { x: 0, y: 0 },
    width: 520,
    height: 340,
    data: { label: 'Legacy', diagramKind: 'mindmap', mermaidCode: 'mindmap\n  root((Root))\n    A' },
  } as any);
  useProjectStore.getState().setFocusedDiagramId(id);
  return id;
}

function renderLegacyFocus(): string {
  captured.props = null;
  recorded.clear();
  return renderToStaticMarkup(React.createElement(FocusDiagramModal));
}

beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

describe('DG-04: Focus sub-canvas mouse / wheel interaction contract (OP-01, OP-02, OP-03)', () => {
  it('mounts the sub-canvas with the same pan / zoom / selection gestures as the Page canvas', () => {
    focusLegacyMindMapDiagram();
    const html = renderLegacyFocus();
    expect(html).toContain('data-testid="focus-diagram-modal"');
    const p = captured.props;
    expect(p, 'sub-canvas ReactFlow mounted').toBeTruthy();

    // OP-01: right-button drag pans (left button is free for selection), context menu suppressed
    expect(p!.panOnDrag).toEqual([2]);
    const ctx = { prevented: false };
    p!.onPaneContextMenu({ preventDefault: () => (ctx.prevented = true) });
    expect(ctx.prevented).toBe(true);

    // OP-02: wheel pans freely, Cmd/Ctrl + wheel zooms
    expect(p!.panOnScroll).toBe(true);
    expect(p!.panOnScrollMode).toBe(PanOnScrollMode.Free);
    expect(p!.zoomOnScroll).toBe(false);
    expect(p!.zoomActivationKeyCode).toEqual(['Meta', 'Control']);

    // OP-03: left-drag marquee needs full enclosure
    expect(p!.selectionOnDrag).toBe(true);
    expect(p!.selectionMode).toBe(SelectionMode.Full);
    expect(p!.selectionKeyCode).toBeNull();
  });
});

describe('DG-06: Focus sub-canvas routing / spacing controls and sub-canvas Connector bar', () => {
  it('renders the Connector type selector (Step / Curve / Line), the Line Jump toggle and the Spacing selector', () => {
    focusLegacyMindMapDiagram();
    const html = renderLegacyFocus();
    expect(html).toContain('data-testid="focus-diagram-edge-routing"');
    for (const id of ['smoothstep', 'bezier', 'straight']) {
      expect(html).toContain(`data-testid="focus-routing-${id}"`);
    }
    expect(html).toContain('data-testid="focus-diagram-line-jump-toggle"');
    expect(html).toContain('data-testid="focus-diagram-spacing"');
    for (const v of ['compact', 'normal', 'spacious']) {
      expect(html).toContain(`<option value="${v}"`);
    }
  });

  it('the selector highlights the Connector type saved on the Diagram (Curve)', () => {
    const id = focusLegacyMindMapDiagram();
    useProjectStore.getState().updateNodeData(id, { customData: { edgeRouting: 'bezier' } });
    const html = renderLegacyFocus();
    const activeOf = (rid: string) => {
      const m = html.match(new RegExp(`<button[^>]*data-testid="focus-routing-${rid}"[^>]*>`));
      return Boolean(m && m[0].includes('bg-indigo-600'));
    };
    expect(activeOf('bezier')).toBe(true);
    expect(activeOf('smoothstep')).toBe(false);
    expect(activeOf('straight')).toBe(false);
  });

  it('Line Jump toggle flips the Diagram-level flag in the store', () => {
    const id = focusLegacyMindMapDiagram();
    renderLegacyFocus();
    const before = useProjectStore.getState().nodes[id].data.lineJump ?? true;
    recorded.get('focus-diagram-line-jump-toggle')!.props.onClick(mouseEvent(0, 0));
    expect(useProjectStore.getState().nodes[id].data.lineJump).toBe(!before);
  });

  it('Spacing presets are the documented Compact / Normal / Spacious ELK values', () => {
    expect(SPACING_PRESETS.compact).toMatchObject({ nodeSpacing: 36, layerSpacing: 60 });
    expect(SPACING_PRESETS.normal).toMatchObject({ nodeSpacing: 50, layerSpacing: 80 });
    expect(SPACING_PRESETS.spacious).toMatchObject({ nodeSpacing: 80, layerSpacing: 130 });
  });

  it('the Connector bar resolves a sub-canvas edge that only exists in React Flow state', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        {
          defaultNodes: [
            { id: 'a', position: { x: 0, y: 0 }, data: {} },
            { id: 'b', position: { x: 100, y: 0 }, data: {} },
          ],
          defaultEdges: [{ id: 'sub-e1', source: 'a', target: 'b', data: { routingType: 'bezier' } }],
        } as any,
        React.createElement(EdgeFloatingActionBar, { edgeId: 'sub-e1' })
      )
    );
    // The bar is not empty: it found the edge in React Flow state and highlights its Curve routing
    expect(html).toContain('data-testid="edge-floating-action-bar"');
    const curve = html.match(/<button[^>]*data-testid="edge-route-bezier"[^>]*>/)![0];
    const step = html.match(/<button[^>]*data-testid="edge-route-smoothstep"[^>]*>/)![0];
    expect(curve).toContain('bg-indigo-600');
    expect(step).not.toContain('bg-indigo-600');
  });
});

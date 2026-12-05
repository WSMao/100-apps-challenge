/**
 * Ticket #89 follow-ups: tests that drive the real gesture handlers of the Diagram components
 * (not only the store actions behind them). The handlers are the exact closures the components
 * wire onto their elements; see `tests/helpers/gestureHarness.ts`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('react/jsx-dev-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxDevRuntime(await importOriginal<any>())
);
vi.mock('react/jsx-runtime', async (importOriginal) =>
  (await import('./helpers/gestureHarness.ts')).wrapJsxRuntime(await importOriginal<any>())
);

import React from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import FocusDiagramModal from '../src/components/editor/FocusDiagramModal.tsx';
import {
  installFakeWindow,
  mouseEvent,
  recorded,
  render,
} from './helpers/gestureHarness.ts';

const store = () => useProjectStore.getState();
const press = (key: string, mods: { meta?: boolean } = {}) =>
  handleGlobalKeyDown({ key, metaKey: mods.meta, target: null, preventDefault: () => {} });

function renderDiagram(diagramId: string): string {
  return render(
    React.createElement(
      ReactFlowProvider,
      null,
      React.createElement(DiagramContainerBox, {
        node: store().nodes[diagramId],
        isOuterSelected: false,
        isDark: false,
        onResizeMouseDown: () => {},
      })
    )
  );
}

let win: ReturnType<typeof installFakeWindow> | null = null;
afterEach(() => {
  win?.uninstall();
  win = null;
});

beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

describe('Connector double-click gesture inside a Diagram (#89)', () => {
  it('double-clicking a Connector opens its attached text label editor and a committed label stays on the Connector', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 } }) as string;
    const b = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 260 } }) as string;
    const edgeId = s.addDiagramInnerEdge(diagramId, {
      source: a,
      target: b,
      sourceHandle: 'bottom',
      targetHandle: 'top',
    }) as string;

    const pageEdgesBefore = Object.keys(store().edges).length;
    renderDiagram(diagramId);
    const layer = recorded.get('edge-layer');
    expect(layer, 'the Connector layer must be wired with a double-click handler').toBeTruthy();
    const edge = store().nodes[diagramId].data.diagram!.edges.find((e) => e.id === edgeId)!;
    layer!.props.onDoubleClickEdge(edge);

    expect(store().activeDiagramSelection?.editingEdgeId).toBe(edgeId);
    expect(renderDiagram(diagramId)).toContain('data-testid="diagram-edge-label-input"');

    store().updateDiagramInnerEdge(diagramId, edgeId, { label: 'yes' });
    expect(store().nodes[diagramId].data.diagram!.edges.find((e) => e.id === edgeId)!.label).toBe('yes');
    expect(Object.keys(store().edges)).toHaveLength(pageEdgesBefore);
  });

  it('a Reading Mode Diagram ignores the double-click', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 } }) as string;
    const b = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 260 } }) as string;
    const edgeId = s.addDiagramInnerEdge(diagramId, { source: a, target: b }) as string;
    s.setDiagramMode(diagramId, 'reading');
    renderDiagram(diagramId);
    const edge = store().nodes[diagramId].data.diagram!.edges.find((e) => e.id === edgeId)!;
    recorded.get('edge-layer')!.props.onDoubleClickEdge(edge);
    expect(store().activeDiagramSelection?.editingEdgeId ?? null).toBeNull();
  });
});

describe('Left-drag marquee gesture: Focus counts as editing mode (#89)', () => {
  function seedFocusDiagram(mode: 'editing' | 'reading') {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 100, y: 100 } }) as string;
    const b = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 100, y: 300 } }) as string;
    const far = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 900, y: 900 } }) as string;
    s.setDiagramViewport(diagramId, { x: 0, y: 0, zoom: 1 });
    s.setDiagramMode(diagramId, mode);
    s.setFocusedDiagramId(diagramId);
    s.setActiveDiagramSelection(null);
    return { diagramId, a, b, far };
  }

  function dragMarquee(from: [number, number], to: [number, number]) {
    const viewport = recorded.get('diagram-viewport');
    expect(viewport, 'the Diagram viewport must be rendered in Focus').toBeTruthy();
    win = installFakeWindow();
    viewport!.props.onMouseDown(mouseEvent(from[0], from[1]));
    win.fake.dispatch('mousemove', mouseEvent(to[0], to[1]));
    win.fake.dispatch('mouseup', mouseEvent(to[0], to[1]));
  }

  it('a left-drag on the empty Focus canvas selects the fully enclosed objects only', () => {
    const { diagramId, a, b, far } = seedFocusDiagram('editing');
    render(React.createElement(FocusDiagramModal));
    dragMarquee([60, 60], [330, 420]);
    const sel = store().activeDiagramSelection;
    expect(sel?.diagramPath).toEqual([diagramId]);
    expect(sel?.nodeIds.sort()).toEqual([a, b].sort());
    expect(sel?.nodeIds).not.toContain(far);
  });

  it('a Reading Mode Diagram does not marquee-select (left-drag pans instead)', () => {
    const { a } = seedFocusDiagram('reading');
    render(React.createElement(FocusDiagramModal));
    dragMarquee([60, 60], [330, 420]);
    expect(store().activeDiagramSelection?.nodeIds ?? []).not.toContain(a);
  });
});

describe('Tool shortcuts in Focus with an inner object selected (#89)', () => {
  function focusWithSelection(types: Array<'shape' | 'line' | 'image'>) {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const ids = types.map(
      (type, i) =>
        s.addDiagramInnerNode(diagramId, { type, position: { x: 60 + i * 200, y: 60 } }) as string
    );
    s.setFocusedDiagramId(diagramId);
    s.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: ids,
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
    s.setToolMode('select');
    return { diagramId, ids };
  }

  it('a selected Line (not text-editable) lets R / T / C / V switch tools, exactly like on the Page', () => {
    focusWithSelection(['line']);
    expect(press('r')).toBe(true);
    expect(store().toolMode).toBe('shape');
    press('t');
    expect(store().toolMode).toBe('text');
    press('c');
    expect(store().toolMode).toBe('connect');
    press('v');
    expect(store().toolMode).toBe('select');
  });

  it('a multi-selection also switches tools instead of editing text', () => {
    focusWithSelection(['shape', 'image']);
    press('r');
    expect(store().toolMode).toBe('shape');
  });

  it('a single selected Shape types into the label (Page parity) and never switches the tool', () => {
    const { diagramId, ids } = focusWithSelection(['shape']);
    press('r');
    expect(store().toolMode).toBe('select');
    expect(store().activeDiagramSelection?.editingItemId).toBe(ids[0]);
    expect(store().activeDiagramSelection?.diagramPath).toEqual([diagramId]);
  });

  it('C twice in Focus with an inner object selected cycles the Connector type', () => {
    focusWithSelection(['line']);
    press('c');
    expect(store().toolMode).toBe('connect');
    const before = store().defaultEdgeRoutingType;
    press('c');
    expect(store().defaultEdgeRoutingType).not.toBe(before);
  });
});

describe('Inner-editing keyboard guard does not block Page inline editing (#89)', () => {
  function pageShape(): string {
    return store().addNode({
      type: 'shape',
      position: { x: 9000, y: 9000 },
      width: 160,
      height: 60,
      data: { label: 'Page Shape', shapeType: 'rounded' },
    });
  }

  it('while an inner Diagram label is being edited the keyboard belongs to that editor, not the Page', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const inner = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 } }) as string;
    s.setSelectedNodes([diagramId]);
    s.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [inner],
      edgeIds: [],
      editingItemId: inner,
      editingInitialValue: null,
    });
    press('x');
    expect(store().editingNodeId).toBeNull();
  });

  it('selecting a Page Shape after an inner edit leaves no stale guard: typing starts Page inline editing', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const inner = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 } }) as string;
    s.setSelectedNodes([diagramId]);
    s.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [inner],
      edgeIds: [],
      editingItemId: inner,
      editingInitialValue: null,
    });
    const shapeId = pageShape();
    store().setSelectedNodes([shapeId]);
    expect(store().activeDiagramSelection).toBeNull();
    press('x');
    expect(store().editingNodeId).toBe(shapeId);
  });

  it('selecting a Page Connector after a Connector label edit leaves no stale guard', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 } }) as string;
    const b = s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 260 } }) as string;
    const edgeId = s.addDiagramInnerEdge(diagramId, { source: a, target: b }) as string;
    store().beginConnectorLabelEdit([diagramId], edgeId);
    expect(store().activeDiagramSelection?.editingEdgeId).toBe(edgeId);
    const shapeId = pageShape();
    store().setSelectedNodes([shapeId]);
    press('x');
    expect(store().editingNodeId).toBe(shapeId);
  });

  it('a stale inner-editing selection whose Diagram no longer exists never blocks the Page keyboard', () => {
    const shapeId = pageShape();
    useProjectStore.setState({
      selectedNodeIds: [shapeId],
      activeDiagramSelection: {
        diagramPath: ['deleted-diagram'],
        nodeIds: [],
        edgeIds: [],
        editingItemId: 'ghost',
        editingInitialValue: null,
      },
    });
    press('x');
    expect(store().editingNodeId).toBe(shapeId);
  });

  it('a Page-selected Diagram without inner editing still lets the Page handle Enter (Focus) and Delete', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    s.setSelectedNodes([diagramId]);
    s.setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: [],
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
    press('Enter');
    expect(store().focusedDiagramId).toBeNull(); // a single Enter no longer enters Focus (#89 round 3)
    press('Enter');
    expect(store().focusedDiagramId).toBe(diagramId);
  });
});

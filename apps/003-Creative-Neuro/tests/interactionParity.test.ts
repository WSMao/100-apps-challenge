/**
 * Ticket #89: Page / Diagram (Editing + Focus) interaction parity matrix.
 *
 * Page behavior is the reference. Every row of the matrix is executed against three drivers
 * (Page, Diagram Editing, Diagram Focus) through the public seam `handleGlobalKeyDown` and the
 * store, and must produce the same observable result. A key pressed while an inner Diagram object
 * is selected must never create or change a Page object.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import type { NeuroNode, ToolMode } from '../src/types/index.ts';
import {
  buildLastCreatedTypePayload,
  buildToolCreationPayload,
  createStandaloneDiagramPayload,
  findDirectionalNeighbor,
  normalizeMarqueeRect,
  resolveInteractionKey,
  PAGE_INTERACTION_POLICY,
  selectInMarquee,
  type InteractionScope,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';

interface Mods {
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}

interface Driver {
  name: string;
  /** a = root shape, b = child shape of a, t = text node placed to the right of a. */
  ids: { a: string; b: string; t: string };
  select(ids: string[]): void;
  press(key: string, mods?: Mods): boolean;
  scopeNodes(): NeuroNode[];
  scopeEdgeCount(): number;
  selected(): string[];
  editing(): { id: string | null; initial: string | null | undefined };
  pageNodeCount(): number;
  pagePositions(): string;
  node(id: string): NeuroNode;
  tool(): ToolMode;
}

const store = () => useProjectStore.getState();

function press(key: string, mods: Mods = {}): boolean {
  return handleGlobalKeyDown({
    key,
    metaKey: mods.meta,
    altKey: mods.alt,
    shiftKey: mods.shift,
    target: null,
    preventDefault: () => {},
  });
}

function makePageDriver(): Driver {
  const s = store();
  const a = s.addNode({
    type: 'shape',
    position: { x: 10000, y: 10000 },
    width: 160,
    height: 60,
    data: { label: 'A', shapeType: 'rounded' },
  });
  const { nodeId: b } = s.addConnectedNode(
    {
      type: 'shape',
      position: { x: 10000, y: 10300 },
      width: 160,
      height: 60,
      data: { label: 'B', shapeType: 'rounded' },
    },
    { source: a, target: '', sourceHandle: 'bottom', targetHandle: 'top' }
  );
  const t = s.addNode({
    type: 'text',
    position: { x: 10400, y: 10000 },
    width: 160,
    height: 40,
    data: { label: 'T' },
  });
  const pageIds = () => Object.keys(store().nodes);
  const own = () => [a, b, t].map((id) => store().nodes[id]);
  return {
    name: 'Page',
    ids: { a, b, t },
    select: (ids) => store().setSelectedNodes(ids),
    press,
    scopeNodes: () => Object.values(store().nodes),
    scopeEdgeCount: () => Object.keys(store().edges).length,
    selected: () => store().selectedNodeIds,
    editing: () => ({
      id: store().editingNodeId,
      initial: store().editingInitialValue,
    }),
    pageNodeCount: () => pageIds().length,
    pagePositions: () => JSON.stringify(own().map((n) => n.position)),
    node: (id) => store().nodes[id],
    tool: () => store().toolMode,
  };
}

function makeDiagramDriver(focus: boolean, mode: 'editing' | 'reading' = 'editing'): Driver {
  const s = store();
  const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 200, y: 200 }));
  s.setSelectedNodes([diagramId]);
  const a = s.addDiagramInnerNode(diagramId, {
    type: 'shape',
    position: { x: 100, y: 100 },
    width: 160,
    height: 60,
    data: { label: 'A', shapeType: 'rounded' },
  }) as string;
  const b = s.addDiagramInnerNode(diagramId, {
    type: 'shape',
    position: { x: 100, y: 400 },
    width: 160,
    height: 60,
    data: { label: 'B', shapeType: 'rounded' },
  }) as string;
  s.addDiagramInnerEdge(diagramId, {
    source: a,
    target: b,
    sourceHandle: 'bottom',
    targetHandle: 'top',
  });
  const t = s.addDiagramInnerNode(diagramId, {
    type: 'text',
    position: { x: 500, y: 100 },
    width: 160,
    height: 40,
    data: { label: 'T' },
  }) as string;
  if (focus) store().setFocusedDiagramId(diagramId);
  if (mode === 'reading') store().setDiagramMode(diagramId, 'reading');
  const doc = () => store().nodes[diagramId].data.diagram!;
  const sel = (ids: string[]) =>
    store().setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: ids,
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
  sel([a]);
  return {
    name: focus ? 'Diagram Focus' : mode === 'reading' ? 'Diagram Reading' : 'Diagram Editing',
    ids: { a, b, t },
    select: sel,
    press,
    scopeNodes: () => doc().nodes,
    scopeEdgeCount: () => doc().edges.length,
    selected: () => store().activeDiagramSelection?.nodeIds ?? [],
    editing: () => ({
      id: store().activeDiagramSelection?.editingItemId ?? null,
      initial: store().activeDiagramSelection?.editingInitialValue,
    }),
    pageNodeCount: () => Object.keys(store().nodes).length,
    pagePositions: () =>
      JSON.stringify(
        Object.values(store().nodes)
          .filter((n) => n.id === diagramId)
          .map((n) => n.position)
      ),
    node: (id) => doc().nodes.find((n) => n.id === id)!,
    tool: () => store().toolMode,
  };
}

const DRIVERS: Array<[string, () => Driver]> = [
  ['Page', makePageDriver],
  ['Diagram Editing', () => makeDiagramDriver(false)],
  ['Diagram Focus', () => makeDiagramDriver(true)],
];

describe.each(DRIVERS)('Interaction parity matrix: %s', (_name, make) => {
  let d: Driver;
  const isDiagram = _name !== 'Page';

  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
    d = make();
  });

  it('Tab on a selected shape adds a connected child in this scope only', () => {
    d.select([d.ids.a]);
    const scopeBefore = d.scopeNodes().length;
    const pageBefore = d.pageNodeCount();
    const edgesBefore = d.scopeEdgeCount();
    expect(d.press('Tab')).toBe(true);
    expect(d.scopeNodes().length).toBe(scopeBefore + 1);
    expect(d.scopeEdgeCount()).toBe(edgesBefore + 1);
    expect(d.pageNodeCount()).toBe(isDiagram ? pageBefore : pageBefore + 1);
    expect(d.selected()).toHaveLength(1);
    expect([d.ids.a, d.ids.b, d.ids.t]).not.toContain(d.selected()[0]);
  });

  it('Enter on a shape adds a sibling in this scope and never creates a Page object from a Diagram', () => {
    d.select([d.ids.b]);
    const scopeBefore = d.scopeNodes().length;
    const pageBefore = d.pageNodeCount();
    expect(d.press('Enter')).toBe(true);
    expect(d.scopeNodes().length).toBe(scopeBefore + 1);
    expect(d.pageNodeCount()).toBe(isDiagram ? pageBefore : pageBefore + 1);
    expect(d.selected()).toHaveLength(1);
    expect(d.selected()[0]).not.toBe(d.ids.b);
  });

  it('Enter on a text object starts inline editing instead of spawning', () => {
    d.select([d.ids.t]);
    const scopeBefore = d.scopeNodes().length;
    expect(d.press('Enter')).toBe(true);
    expect(d.scopeNodes().length).toBe(scopeBefore);
    expect(d.editing().id).toBe(d.ids.t);
  });

  it('typing a printable character replaces content; Space appends; F2 edits as-is', () => {
    d.select([d.ids.a]);
    expect(d.press('x')).toBe(true);
    expect(d.editing()).toEqual({ id: d.ids.a, initial: 'x' });

    useProjectStore.getState().resetToSeed();
    d = make();
    d.select([d.ids.a]);
    expect(d.press(' ')).toBe(true);
    expect(d.editing()).toEqual({ id: d.ids.a, initial: ' ' });

    useProjectStore.getState().resetToSeed();
    d = make();
    d.select([d.ids.a]);
    expect(d.press('F2')).toBe(true);
    expect(d.editing().id).toBe(d.ids.a);
    expect(d.editing().initial ?? null).toBeNull();
  });

  it('Alt+Arrow spawns a connected node in that direction', () => {
    d.select([d.ids.a]);
    const scopeBefore = d.scopeNodes().length;
    const edgesBefore = d.scopeEdgeCount();
    const pageBefore = d.pageNodeCount();
    expect(d.press('ArrowRight', { alt: true })).toBe(true);
    expect(d.scopeNodes().length).toBe(scopeBefore + 1);
    expect(d.scopeEdgeCount()).toBe(edgesBefore + 1);
    expect(d.pageNodeCount()).toBe(isDiagram ? pageBefore : pageBefore + 1);
    const created = d.node(d.selected()[0]);
    expect(created.position.x).toBeGreaterThan(d.node(d.ids.a).position.x);
  });

  it('plain Arrow jumps the selection to the nearest object in that direction', () => {
    d.select([d.ids.a]);
    expect(d.press('ArrowRight')).toBe(true);
    expect(d.selected()).toEqual([d.ids.t]);
    expect(d.press('ArrowLeft')).toBe(true);
    expect(d.selected()).toEqual([d.ids.a]);
    expect(d.press('ArrowDown')).toBe(true);
    expect(d.selected()).toEqual([d.ids.b]);
  });

  it('Cmd+Arrow nudges by 1px and Cmd+Shift+Arrow by 10px', () => {
    d.select([d.ids.a]);
    const before = d.node(d.ids.a).position;
    expect(d.press('ArrowRight', { meta: true })).toBe(true);
    expect(d.node(d.ids.a).position).toEqual({ x: before.x + 1, y: before.y });
    expect(d.press('ArrowDown', { meta: true, shift: true })).toBe(true);
    expect(d.node(d.ids.a).position).toEqual({ x: before.x + 1, y: before.y + 10 });
  });

  it('Delete removes the selected object (and its Connectors) from this scope only', () => {
    d.select([d.ids.a]);
    const pageBefore = d.pageNodeCount();
    expect(d.press('Delete')).toBe(true);
    expect(d.scopeNodes().find((n) => n.id === d.ids.a)).toBeUndefined();
    expect(d.pageNodeCount()).toBe(isDiagram ? pageBefore : pageBefore - 1);
  });

  it('Cmd+G groups multiple objects and Cmd+G again ungroups', () => {
    d.select([d.ids.a, d.ids.t]);
    expect(d.press('g', { meta: true })).toBe(true);
    const gidA = d.node(d.ids.a).groupId || d.node(d.ids.a).data.groupId;
    expect(gidA).toBeTruthy();
    expect(d.node(d.ids.t).groupId || d.node(d.ids.t).data.groupId).toBe(gidA);
    d.select([d.ids.a, d.ids.t]);
    expect(d.press('g', { meta: true })).toBe(true);
    expect(d.node(d.ids.a).groupId || d.node(d.ids.a).data.groupId).toBeFalsy();
  });

  it('single-key tool shortcuts select tools and C twice cycles the Connector type', () => {
    d.select([]);
    expect(d.press('r')).toBe(true);
    expect(d.tool()).toBe('shape');
    expect(d.press('t')).toBe(true);
    expect(d.tool()).toBe('text');
    expect(d.press('v')).toBe(true);
    expect(d.tool()).toBe('select');
    expect(d.press('c')).toBe(true);
    expect(d.tool()).toBe('connect');
    const routingBefore = store().defaultEdgeRoutingType;
    expect(d.press('c')).toBe(true);
    expect(store().defaultEdgeRoutingType).not.toBe(routingBefore);
  });

  it('Escape leaves the selection state without creating anything', () => {
    d.select([d.ids.a]);
    const pageBefore = d.pageNodeCount();
    d.press('Escape');
    expect(d.pageNodeCount()).toBe(pageBefore);
  });
});

describe('Interaction scope rules (#89)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('Enter x2 on a Page-selected Diagram enters Focus and creates no Page object', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 200, y: 200 }));
    s.setSelectedNodes([diagramId]);
    const before = Object.keys(store().nodes).length;
    expect(press('Enter')).toBe(true);
    expect(store().focusedDiagramId).toBeNull();
    expect(press('Enter')).toBe(true);
    expect(store().focusedDiagramId).toBe(diagramId);
    expect(Object.keys(store().nodes).length).toBe(before);
  });

  it('Enter with an inner Diagram object selected acts inside the Diagram even though the Diagram stays Page-selected', () => {
    const d = makeDiagramDriver(false);
    const diagramId = store().activeDiagramSelection!.diagramPath[0];
    d.select([d.ids.b]);
    // React Flow re-selects the host Diagram on the Page when its inner object is clicked
    store().setSelectedNodes([diagramId]);
    expect(store().selectedNodeIds).toEqual([diagramId]);
    const pageBefore = d.pageNodeCount();
    press('Enter');
    expect(d.pageNodeCount()).toBe(pageBefore);
    expect(store().focusedDiagramId).toBeNull();
    expect(d.scopeNodes()).toHaveLength(4);
  });

  it('Reading Mode Diagram scope is read-only: Tab / Enter / Delete create or remove nothing', () => {
    const d = makeDiagramDriver(false, 'reading');
    d.select([d.ids.a]);
    const pageBefore = d.pageNodeCount();
    const scopeBefore = d.scopeNodes().length;
    press('Tab');
    press('Enter');
    press('Delete');
    expect(d.pageNodeCount()).toBe(pageBefore);
    expect(d.scopeNodes()).toHaveLength(scopeBefore);
  });

  it('Focus Mode with no inner selection still switches tools (Focus tool shortcuts)', () => {
    const d = makeDiagramDriver(true);
    d.select([]);
    expect(press('r')).toBe(true);
    expect(store().toolMode).toBe('shape');
  });

  it('Pure Mermaid Mode limits the tool shortcuts to the active Mermaid type', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    s.setSelectedNodes([diagramId]);
    s.updateDiagramDocument(diagramId, (doc) => ({ ...doc, pureMermaidMode: true }));
    s.setFocusedDiagramId(diagramId);
    s.setToolMode('select');
    press('p'); // freehand is out of Mermaid scope
    expect(store().toolMode).toBe('select');
    press('r');
    expect(store().toolMode).toBe('shape');
  });

  it('a double-clicked Connector gets an attached text label in both scopes', () => {
    const page = makePageDriver();
    const pageEdgeId = Object.keys(store().edges)[0];
    store().beginConnectorLabelEdit(null, pageEdgeId);
    expect(store().editingEdgeId).toBe(pageEdgeId);

    useProjectStore.getState().resetToSeed();
    const dd = makeDiagramDriver(false);
    void page;
    const diagramId = store().activeDiagramSelection!.diagramPath[0];
    const edgeId = store().nodes[diagramId].data.diagram!.edges[0].id;
    store().beginConnectorLabelEdit([diagramId], edgeId);
    expect(store().activeDiagramSelection?.editingEdgeId).toBe(edgeId);
    store().updateDiagramInnerEdge(diagramId, edgeId, { label: 'yes' });
    expect(store().nodes[diagramId].data.diagram!.edges[0].label).toBe('yes');
    void dd;
  });
});

describe('MindMap created inside a Diagram keeps using the MindMap interaction layer (#89)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('resolves a Diagram -> MindMap path and routes Tab through the MindMap layer, not the Diagram scope', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const mmId = s.addDiagramInnerNode(diagramId, {
      type: 'mindmap',
      position: { x: 20, y: 20 },
    }) as string;
    const path = [diagramId, mmId];
    const mm = store().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === mmId)!;
    const rootId = mm.data.mindmap!.mainRootId!;
    expect(rootId).toBeTruthy();

    const pageBefore = Object.keys(store().nodes).length;
    const diagramNodesBefore = store().nodes[diagramId].data.diagram!.nodes.length;
    const mmNodesBefore = mm.data.mindmap!.nodes.length;

    store().setActiveMindMapSelection({
      mindmapPath: path,
      nodeIds: [rootId],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });
    expect(press('Tab')).toBe(true);

    const after = store().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === mmId)!;
    expect(after.data.mindmap!.nodes.length).toBe(mmNodesBefore + 1);
    expect(store().nodes[diagramId].data.diagram!.nodes.length).toBe(diagramNodesBefore);
    expect(Object.keys(store().nodes).length).toBe(pageBefore);
  });
});

describe('Handles / FAB render parity: Page vs Diagram (#89)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  const renderBox = (diagramId: string) =>
    renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(DiagramContainerBox, {
          node: useProjectStore.getState().nodes[diagramId],
          isOuterSelected: false,
          isDark: false,
          onResizeMouseDown: () => {},
        })
      )
    );

  it('a selected inner Shape shows 8 Resize handles, 4 `+` handles and the Page Floating Action Bar', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const shapeId = s.addDiagramInnerNode(diagramId, {
      type: 'shape',
      position: { x: 40, y: 40 },
      data: { label: 'S' },
    }) as string;
    const html = renderBox(diagramId);
    // Page Shape: 4 edge strips + 4 corners, 4 `+` source handles, node-floating-action-bar
    const resize = html.match(new RegExp(`data-testid="diagram-inner-resize-(n|s|e|w|nw|ne|sw|se)"`, 'g')) || [];
    expect(resize).toHaveLength(8);
    for (const dir of ['top', 'right', 'bottom', 'left']) {
      expect(html).toContain(`data-testid="diagram-inner-plus-${shapeId}-${dir}"`);
    }
    expect(html).toContain('data-testid="node-floating-action-bar"');
    expect(html).toContain(`data-testid="diagram-inner-floating-bar-${diagramId}"`);
  });

  it('a selected inner Line shows its endpoint + rotate handles instead of Resize handles, like the Page Line', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    s.addDiagramInnerNode(diagramId, { type: 'line', position: { x: 40, y: 40 } });
    const html = renderBox(diagramId);
    expect(html).toContain('data-testid="diagram-line-handle-start"');
    expect(html).toContain('data-testid="diagram-line-handle-end"');
    expect(html).toContain('data-testid="diagram-line-handle-rotate"');
    expect(html).not.toContain('data-testid="diagram-inner-resize-se"');
  });

  it('Reading Mode hides handles and the bar (read-only like a Page-locked object)', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    s.addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 } });
    s.setDiagramMode(diagramId, 'reading');
    const html = renderBox(diagramId);
    expect(html).not.toContain('data-testid="diagram-inner-resize-se"');
    expect(html).not.toContain('data-testid="node-floating-action-bar"');
  });

  it('a nested Diagram and a nested MindMap render as the real containers', () => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const nestedD = s.addDiagramInnerNode(diagramId, { type: 'diagram', position: { x: 10, y: 10 } }) as string;
    const nestedM = s.addDiagramInnerNode(diagramId, { type: 'mindmap', position: { x: 10, y: 400 } }) as string;
    const html = renderBox(diagramId);
    expect(html).toContain(`data-testid="diagram-node-${nestedD}"`);
    expect(html).toContain(`data-testid="diagram-header-${nestedD}"`);
    expect(html).toContain('data-mindmap-world="true"');
    expect(html).toContain(`data-testid="diagram-inner-node-${nestedM}"`);
  });
});

describe('Objects created inside a Diagram are identical to the same object on the Page (#89)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  const TOOLS = ['shape', 'text', 'line', 'frame', 'diagram', 'mindmap', 'image'] as const;
  const scalars = (n: NeuroNode) => {
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.data)) {
      if (k === 'mermaidId') continue; // per-Diagram short id alias, Page objects have none
      if (k === 'diagram' || k === 'mindmap') {
        data[k] = Boolean(v);
      } else {
        data[k] = v;
      }
    }
    return { type: n.type, width: n.width, height: n.height, locked: n.locked, zIndex: n.zIndex, data };
  };

  it.each(TOOLS)('%s tool creates the same object (look + defaults) on Page and in a Diagram', (tool) => {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const payload = buildToolCreationPayload(tool, { x: 50, y: 60 }, { isDark: false })!;
    expect(payload).not.toBeNull();

    const pageId = store().addNode(payload);
    const innerId = store().addDiagramInnerNode(diagramId, payload) as string;
    const onPage = store().nodes[pageId];
    const inner = store().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === innerId)!;

    expect(scalars(inner)).toEqual(scalars(onPage));
    expect(inner.position).toEqual(onPage.position);
  });

  it('independent literal expectations: a Shape is 160x60 rounded white with dark text', () => {
    const payload = buildToolCreationPayload('shape', { x: 0, y: 0 }, { isDark: false })!;
    const diagramId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const id = store().addDiagramInnerNode(diagramId, payload) as string;
    const n = store().nodes[diagramId].data.diagram!.nodes.find((x) => x.id === id)!;
    expect(n.width).toBe(160);
    expect(n.height).toBe(60);
    expect(n.data.shapeType).toBe('rounded');
    expect(n.data.backgroundColor).toBe('#ffffff');
    expect(n.data.color).toBe('#0f172a');
    expect(n.data.borderWidth).toBe(1.5);
  });

  it('double-click spawn centers the last created type like the Page does', () => {
    const s = store();
    s.addNode({ type: 'text', position: { x: 0, y: 0 }, data: { label: 'seed' } });
    const pageId = s.spawnNodeForLastCreatedType({ x: 500, y: 400 });
    const diagramId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const payload = buildLastCreatedTypePayload('text', { x: 500, y: 400 }, { isDark: false });
    const innerId = store().addDiagramInnerNode(diagramId, payload) as string;
    const onPage = store().nodes[pageId];
    const inner = store().nodes[diagramId].data.diagram!.nodes.find((n) => n.id === innerId)!;
    expect(onPage.type).toBe('text');
    expect(scalars(inner)).toEqual(scalars(onPage));
    expect(inner.position).toEqual(onPage.position);
  });
});

describe('Shared interaction layer (pure)', () => {
  const node = (id: string, x: number, y: number, extra: Partial<NeuroNode> = {}): NeuroNode => ({
    id,
    type: 'shape',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label: id },
    ...extra,
  });

  const scope = (over: Partial<InteractionScope> = {}): InteractionScope => ({
    kind: 'diagram',
    path: ['d'],
    nodes: [node('a', 0, 0), node('d2', 300, 0, { type: 'diagram' })],
    edges: [],
    selectedNodeIds: ['a'],
    selectedEdgeIds: [],
    toolMode: 'select',
    editable: true,
    ...over,
  });

  it('resolves keys to commands bound to the scope, not to a container', () => {
    expect(resolveInteractionKey(scope(), PAGE_INTERACTION_POLICY, { key: 'Enter' })).toEqual({
      type: 'spawn-sibling',
    });
    expect(
      resolveInteractionKey(scope({ selectedNodeIds: ['d2'] }), PAGE_INTERACTION_POLICY, {
        key: 'Enter',
      })
    ).toEqual({ type: 'enter-focus', nodeId: 'd2' });
    expect(
      resolveInteractionKey(scope({ editable: false }), PAGE_INTERACTION_POLICY, { key: 'Enter' })
    ).toBeNull();
  });

  it('lets a different policy change behavior without touching the resolver', () => {
    const noFocus = { ...PAGE_INTERACTION_POLICY, containerEnter: () => null };
    expect(
      resolveInteractionKey(scope({ selectedNodeIds: ['d2'] }), noFocus, { key: 'Enter' })
    ).toEqual({ type: 'spawn-sibling' });
  });

  it('finds the directional neighbor and the marquee selection with full enclosure only', () => {
    const nodes = [node('a', 0, 0), node('b', 200, 0), node('c', 0, 200)];
    expect(findDirectionalNeighbor(nodes, 'a', 'ArrowRight')).toBe('b');
    expect(findDirectionalNeighbor(nodes, 'a', 'ArrowDown')).toBe('c');
    expect(findDirectionalNeighbor(nodes, 'a', 'ArrowUp')).toBeNull();

    const edges = [{ id: 'e1', source: 'a', target: 'b' }, { id: 'e2', source: 'a', target: 'c' }];
    const rect = normalizeMarqueeRect({ x: 320, y: 100 }, { x: -10, y: -10 });
    const hit = selectInMarquee(nodes, edges as never, rect);
    expect(hit.nodeIds.sort()).toEqual(['a', 'b']);
    expect(hit.edgeIds).toEqual(['e1']);
    const partial = selectInMarquee(nodes, edges as never, { minX: 0, minY: 0, maxX: 150, maxY: 30 });
    expect(partial.nodeIds).toEqual([]);
  });
});

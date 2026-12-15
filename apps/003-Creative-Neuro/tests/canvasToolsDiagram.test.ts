/**
 * #261 — Canvas Tools: create a Diagram and draw inside it (inner nodes and Connectors, Mermaid
 * kept in sync, read one Diagram's inside, Lock, one Undo step per batch) (spec #248).
 * Public seams: `executeCanvasToolCalls` and `readCanvas` against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, readCanvas, type CanvasToolCall } from '../src/canvasTools/index.ts';
import type { DiagramDocument } from '../src/types/index.ts';
import { parseMermaid, validateFlowchartMermaidSyntax } from '../src/engine/index.ts';

const store = useProjectStore;

function run(...calls: CanvasToolCall[]) {
  return executeCanvasToolCalls(store, calls);
}

function ok(...calls: CanvasToolCall[]) {
  const batch = run(...calls);
  expect(batch).toMatchObject({ ok: true });
  return batch.results.map((r) => (r.status === 'ok' ? r.result : {}));
}

function errorOf(...calls: CanvasToolCall[]): string {
  const batch = run(...calls);
  expect(batch.ok).toBe(false);
  const failed = batch.results.find((r) => r.status === 'error');
  if (!failed || failed.status !== 'error') throw new Error(`expected an error, got ${JSON.stringify(batch)}`);
  return failed.error;
}

/** A fresh, empty Page with no Undo history. */
function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
}

const node = (id: string) => store.getState().nodes[id];
const doc = (diagramId: string) => node(diagramId).data.diagram as DiagramDocument;
const pastSteps = () => store.temporal.getState().pastStates.length;

describe('#261 create_diagram', () => {
  beforeEach(freshPage);

  it('creates an empty Diagram on the current Page with the manual defaults and returns its id', () => {
    const [{ id }] = ok({ name: 'create_diagram', args: { x: 50, y: 60 } });

    const diagram = node(id as string);
    expect(diagram.type).toBe('diagram');
    expect(diagram.position).toEqual({ x: 50, y: 60 });
    expect([diagram.width, diagram.height]).toEqual([520, 340]);
    expect(diagram.data.title).toBe('Untitled Diagram');
    expect(doc(id as string)).toMatchObject({ nodes: [], edges: [], mode: 'editing' });
    const page = store.getState().pages[store.getState().activePageId];
    expect(page.nodeIds).toContain(id);
  });

  it('takes a title and size', () => {
    const [{ id }] = ok({ name: 'create_diagram', args: { title: 'Login flow', width: 800, height: 500 } });
    expect(node(id as string).data).toMatchObject({ title: 'Login flow', label: 'Login flow' });
    expect([node(id as string).width, node(id as string).height]).toEqual([800, 500]);
  });
});

describe('#261 create_diagram_node', () => {
  beforeEach(freshPage);

  it('adds a node inside a Diagram created earlier in the same batch, with the manual defaults', () => {
    const [{ id: diagramId }, { id: nodeId }] = ok(
      { name: 'create_diagram', args: { ref: 'd' } },
      { name: 'create_diagram_node', args: { diagramId: 'd', x: 40, y: 30 } }
    );

    const inner = doc(diagramId as string).nodes;
    expect(inner).toHaveLength(1);
    expect(inner[0]).toMatchObject({
      id: nodeId,
      type: 'shape',
      position: { x: 40, y: 30 },
      width: 160,
      height: 60,
      data: { label: 'New Node', shapeType: 'rounded', borderColor: '#cbd5e1' },
    });
    // Inner nodes live in the Diagram's document, not on the Page.
    expect(store.getState().nodes[nodeId as string]).toBeUndefined();
  });

  it('takes shape, text, size, Style and Text type', () => {
    const [{ id: diagramId }] = ok({ name: 'create_diagram', args: {} });
    const [{ id: box }, { id: note }] = ok(
      {
        name: 'create_diagram_node',
        args: { diagramId, shape: 'diamond', text: 'OK?', width: 200, style: { backgroundColor: '#fde68a', textColor: '#111827' } },
      },
      { name: 'create_diagram_node', args: { diagramId, type: 'text', text: 'note' } }
    );
    const byId = Object.fromEntries(doc(diagramId as string).nodes.map((n) => [n.id, n]));
    expect(byId[box as string]).toMatchObject({
      width: 200,
      height: 90,
      data: { label: 'OK?', shapeType: 'diamond', backgroundColor: '#fde68a', color: '#111827' },
    });
    expect(byId[note as string]).toMatchObject({ type: 'text', width: 160, height: 40, data: { label: 'note' } });
  });

  it('keeps the Mermaid text in sync, and it parses', () => {
    const [{ id: diagramId }] = ok({ name: 'create_diagram', args: {} });
    ok({ name: 'create_diagram_node', args: { diagramId, text: 'Start' } });

    const code = doc(diagramId as string).mermaidCode ?? '';
    expect(code).toMatch(/rnd_1\("Start"\)|rnd_1/);
    expect(code).toContain('Start');
    expect(validateFlowchartMermaidSyntax(code)).toBeNull();
    expect(parseMermaid(code).nodes.map((n) => n.id)).toEqual(['rnd_1']);
  });

  it('turns Mermaid sync on for a Diagram it creates, so later manual edits stay in sync too', () => {
    const [{ id: diagramId }] = ok({ name: 'create_diagram', args: {} });
    expect(doc(diagramId as string).mermaidSyncEnabled).toBe(true);
  });

  it('follows the Diagram\'s Mermaid sync toggle: with sync off the Mermaid text is left alone, like a manual edit', () => {
    const [{ id: diagramId }] = ok({ name: 'create_diagram', args: {} });
    store.getState().setDiagramMermaidSyncEnabled(diagramId as string, false);
    store.getState().setDiagramMermaidCode(diagramId as string, 'flowchart TB\n  hand["Hand written"]\n');

    ok({ name: 'create_diagram_node', args: { diagramId, text: 'Start' } });

    expect(doc(diagramId as string).mermaidCode).toBe('flowchart TB\n  hand["Hand written"]\n');
  });

  it('rejects a diagramId that is not a Diagram on the current Page', () => {
    const shapeId = store.getState().addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'x' } });
    expect(errorOf({ name: 'create_diagram_node', args: { diagramId: 'nope' } })).toMatch(/no Diagram with id "nope" on the current Page/);
    expect(errorOf({ name: 'create_diagram_node', args: { diagramId: shapeId } })).toMatch(/is a shape, not a Diagram/);
  });

  it('leaves the user\'s selection alone', () => {
    const [{ id: diagramId }] = ok({ name: 'create_diagram', args: {} });
    store.getState().setSelectedNodes([diagramId as string]);
    ok({ name: 'create_diagram_node', args: { diagramId } });
    expect(store.getState().selectedNodeIds).toEqual([diagramId]);
    expect(store.getState().activeDiagramSelection).toBeNull();
  });
});

/** A Diagram holding nodes `a` ("A") and `b` ("B") joined by Connector `e`; returns their ids. */
function diagramWithTwoNodes() {
  const [{ id: diagramId }, { id: a }, { id: b }, { id: e }] = ok(
    { name: 'create_diagram', args: { ref: 'd' } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'A', x: 0, y: 0, ref: 'a' } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'B', x: 0, y: 200, ref: 'b' } },
    { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'a', targetId: 'b', label: 'next' } }
  );
  store.temporal.getState().clear();
  return { diagramId, a, b, e } as Record<'diagramId' | 'a' | 'b' | 'e', string>;
}

const inner = (diagramId: string, id: string) => doc(diagramId).nodes.find((n) => n.id === id);

describe('#261 update_diagram_node', () => {
  beforeEach(freshPage);

  it('changes only the given properties of an inner node', () => {
    const [{ id: diagramId }, { id }] = ok(
      { name: 'create_diagram', args: { ref: 'd' } },
      { name: 'create_diagram_node', args: { diagramId: 'd', text: 'Old', style: { fontSize: 14 } } }
    );
    const before = inner(diagramId as string, id as string)!;

    ok({ name: 'update_diagram_node', args: { diagramId, id, text: 'New', x: 300, y: 120, width: 220, shape: 'hexagon', style: { borderColor: '#b45309' } } });

    const after = inner(diagramId as string, id as string)!;
    expect(after.position).toEqual({ x: 300, y: 120 });
    expect([after.width, after.height]).toEqual([220, before.height]);
    expect(after.data).toEqual({ ...before.data, label: 'New', shapeType: 'hexagon', borderColor: '#b45309' });
    expect(doc(diagramId as string).mermaidCode).toContain('New');
  });

  it('moving a Logical Group member moves the whole group by the same offset, as a drag in the Diagram does', () => {
    const { diagramId, a, b } = diagramWithTwoNodes();
    store.getState().groupDiagramInnerNodes(diagramId, [a, b]);

    ok({ name: 'update_diagram_node', args: { diagramId, id: a, x: 50, y: 10 } });

    expect(inner(diagramId, a)!.position).toEqual({ x: 50, y: 10 });
    expect(inner(diagramId, b)!.position).toEqual({ x: 50, y: 210 });
  });

  it('moving a Logical Group member is rejected when another member is locked', () => {
    const { diagramId, a, b } = diagramWithTwoNodes();
    store.getState().groupDiagramInnerNodes(diagramId, [a, b]);
    store.getState().updateDiagramInnerNode(diagramId, b, { locked: true, data: { locked: true } });

    expect(errorOf({ name: 'update_diagram_node', args: { diagramId, id: a, x: 50 } })).toMatch(/"B"\) is locked/);
    expect(inner(diagramId, a)!.position).toEqual({ x: 0, y: 0 });
  });

  it('rejects an id that is not in the Diagram', () => {
    const [{ id: diagramId }] = ok({ name: 'create_diagram', args: {} });
    expect(errorOf({ name: 'update_diagram_node', args: { diagramId, id: 'nope', text: 'x' } })).toMatch(
      /no object with id "nope" in the Diagram/
    );
  });

  it('can lock an inner node, after which it is rejected', () => {
    const { diagramId, a } = diagramWithTwoNodes();
    ok({ name: 'update_diagram_node', args: { diagramId, id: a, locked: true } });
    expect(inner(diagramId, a)?.data.locked).toBe(true);
    expect(errorOf({ name: 'update_diagram_node', args: { diagramId, id: a, text: 'x' } })).toMatch(/is locked/);
  });
});

describe('#261 delete_diagram_nodes', () => {
  beforeEach(freshPage);

  it('deletes inner nodes and the Connectors attached to them', () => {
    const { diagramId, a, b } = diagramWithTwoNodes();
    ok({ name: 'delete_diagram_nodes', args: { diagramId, ids: [a] } });
    expect(doc(diagramId).nodes.map((n) => n.id)).toEqual([b]);
    expect(doc(diagramId).edges).toEqual([]);
    expect(doc(diagramId).mermaidCode).not.toContain('"A"');
  });

  it('rejects the whole call when one id does not exist (nothing is deleted)', () => {
    const { diagramId, a } = diagramWithTwoNodes();
    expect(errorOf({ name: 'delete_diagram_nodes', args: { diagramId, ids: [a, 'nope'] } })).toMatch(/"nope"/);
    expect(doc(diagramId).nodes).toHaveLength(2);
  });
});

describe('#261 Diagram Connectors', () => {
  beforeEach(freshPage);

  it('connects two inner nodes with the Diagram defaults plus a label, in Mermaid too', () => {
    const { diagramId, a, b, e } = diagramWithTwoNodes();
    const edge = doc(diagramId).edges.find((x) => x.id === e)!;
    expect(edge).toMatchObject({ source: a, target: b, type: 'smoothstep', data: { arrowEnd: true, label: 'next', routingType: 'smoothstep' } });
    const code = doc(diagramId).mermaidCode ?? '';
    expect(validateFlowchartMermaidSyntax(code)).toBeNull();
    expect(parseMermaid(code).edges).toMatchObject([{ source: 'rnd_1', target: 'rnd_2', label: 'next' }]);
  });

  it('rejects a Connector whose end is not in the Diagram', () => {
    const { diagramId, a } = diagramWithTwoNodes();
    const pageShape = store.getState().addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'x' } });
    expect(errorOf({ name: 'create_diagram_connector', args: { diagramId, sourceId: a, targetId: pageShape } })).toMatch(
      /target object ".*" does not exist in the Diagram/
    );
    expect(errorOf({ name: 'create_diagram_connector', args: { diagramId, sourceId: 'nope', targetId: a } })).toMatch(
      /source object "nope" does not exist in the Diagram/
    );
  });

  it('changes a Connector\'s ends, label and look', () => {
    const { diagramId, a, b, e } = diagramWithTwoNodes();
    ok({ name: 'update_diagram_connector', args: { diagramId, id: e, sourceId: b, targetId: a, label: 'back', style: { lineStyle: 'dashed' }, routing: 'straight' } });
    const edge = doc(diagramId).edges.find((x) => x.id === e)!;
    expect(edge).toMatchObject({ source: b, target: a, type: 'straight', data: { label: 'back', lineStyle: 'dashed', routingType: 'straight', arrowEnd: true } });
    expect(parseMermaid(doc(diagramId).mermaidCode ?? '').edges).toMatchObject([{ source: 'rnd_2', target: 'rnd_1', label: 'back' }]);
  });

  it('deletes a Connector and keeps its ends', () => {
    const { diagramId, e } = diagramWithTwoNodes();
    ok({ name: 'delete_diagram_connector', args: { diagramId, id: e } });
    expect(doc(diagramId).edges).toEqual([]);
    expect(doc(diagramId).nodes).toHaveLength(2);
    expect(errorOf({ name: 'delete_diagram_connector', args: { diagramId, id: e } })).toMatch(/no Connector with id/);
  });
});

describe('#261 Lock: a locked Diagram rejects every inner change', () => {
  beforeEach(freshPage);

  it.each<[string, (ids: Record<string, string>) => CanvasToolCall]>([
    ['create_diagram_node', ({ diagramId }) => ({ name: 'create_diagram_node', args: { diagramId } })],
    ['update_diagram_node', ({ diagramId, a }) => ({ name: 'update_diagram_node', args: { diagramId, id: a, text: 'x' } })],
    ['delete_diagram_nodes', ({ diagramId, a }) => ({ name: 'delete_diagram_nodes', args: { diagramId, ids: [a] } })],
    ['create_diagram_connector', ({ diagramId, a, b }) => ({ name: 'create_diagram_connector', args: { diagramId, sourceId: b, targetId: a } })],
    ['update_diagram_connector', ({ diagramId, e }) => ({ name: 'update_diagram_connector', args: { diagramId, id: e, label: 'x' } })],
    ['delete_diagram_connector', ({ diagramId, e }) => ({ name: 'delete_diagram_connector', args: { diagramId, id: e } })],
  ])('%s', (_name, call) => {
    const ids = diagramWithTwoNodes();
    store.getState().setNodeLocked(ids.diagramId, true);
    const before = doc(ids.diagramId);

    expect(errorOf(call(ids))).toMatch(/inside the locked Diagram|is locked/);
    expect(doc(ids.diagramId)).toBe(before);
  });

  it('a Diagram inside a locked Frame is locked too', () => {
    const ids = diagramWithTwoNodes();
    const frame = store.getState().addNode({ type: 'frame', position: { x: -50, y: -50 }, width: 2000, height: 2000, data: { label: 'F' } });
    store.getState().updateNodeData(ids.diagramId, {});
    store.setState((s) => {
      s.nodes[ids.diagramId] = { ...s.nodes[ids.diagramId], parentId: frame };
    });
    store.getState().setNodeLocked(frame, true);
    expect(errorOf({ name: 'create_diagram_node', args: { diagramId: ids.diagramId } })).toMatch(/inside the locked Frame/);
  });

  it('a Connector touching a locked inner node cannot be changed', () => {
    const ids = diagramWithTwoNodes();
    ok({ name: 'update_diagram_node', args: { diagramId: ids.diagramId, id: ids.b, locked: true } });
    expect(errorOf({ name: 'delete_diagram_connector', args: { diagramId: ids.diagramId, id: ids.e } })).toMatch(/its target .* is locked/);
  });
});

describe('#261 Undo and rollback', () => {
  beforeEach(freshPage);

  it('a whole Diagram drawn in one batch is one Undo step, and Redo brings it back', () => {
    run(
      { name: 'create_diagram', args: { ref: 'd' } },
      { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'a' } },
      { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'b' } },
      { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'a', targetId: 'b' } },
      { name: 'update_diagram_node', args: { diagramId: 'd', id: 'a', text: 'Go' } }
    );
    expect(pastSteps()).toBe(1);
    const page = () => store.getState().pages[store.getState().activePageId];
    const diagramId = page().nodeIds[0];
    expect(doc(diagramId).nodes).toHaveLength(2);

    store.getState().undo();
    expect(page().nodeIds).toEqual([]);
    store.getState().redo();
    expect(doc(diagramId).edges).toHaveLength(1);
  });

  it('inner edits to an existing Diagram are one Undo step', () => {
    const { diagramId, a, b } = diagramWithTwoNodes();
    ok(
      { name: 'update_diagram_node', args: { diagramId, id: a, text: 'A2' } },
      { name: 'delete_diagram_nodes', args: { diagramId, ids: [b] } }
    );
    expect(pastSteps()).toBe(1);
    store.getState().undo();
    expect(doc(diagramId).nodes.map((n) => n.data.label)).toEqual(['A', 'B']);
  });

  it('a failing call puts the Diagram back as it was', () => {
    const { diagramId, a } = diagramWithTwoNodes();
    const before = doc(diagramId);
    errorOf(
      { name: 'update_diagram_node', args: { diagramId, id: a, text: 'changed' } },
      { name: 'create_diagram_connector', args: { diagramId, sourceId: a, targetId: 'nope' } }
    );
    expect(doc(diagramId)).toBe(before);
    expect(pastSteps()).toBe(0);
  });
});

describe('#261 Reading mode', () => {
  beforeEach(freshPage);

  it('the AI can still draw in a Diagram the user is only reading, and it stays in Reading mode', () => {
    const { diagramId } = diagramWithTwoNodes();
    store.getState().setDiagramMode(diagramId, 'reading');
    ok({ name: 'create_diagram_node', args: { diagramId, text: 'C' } });
    expect(doc(diagramId).nodes).toHaveLength(3);
    expect(doc(diagramId).mode).toBe('reading');
  });
});

describe('#261 read one Diagram\'s inside', () => {
  beforeEach(freshPage);

  it('reads only the inner nodes and Connectors of the Diagram, in Diagram coordinates', () => {
    const { diagramId, a, b, e } = diagramWithTwoNodes();
    store.getState().addNode({ id: 'other', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'Elsewhere' } });
    ok({ name: 'update_diagram_node', args: { diagramId, id: b, locked: true } });

    const summary = readCanvas(store, { diagramId });

    // The Diagram itself as on the Page, then its inside.
    expect(summary.objects).toEqual([expect.objectContaining({ id: diagramId, type: 'diagram', text: 'Untitled Diagram' })]);
    expect(summary.connectors).toEqual([]);
    expect(summary.diagram).toMatchObject({ id: diagramId, direction: 'TB' });
    expect(summary.diagram?.objects).toEqual([
      expect.objectContaining({ id: a, type: 'shape', shape: 'rounded', text: 'A', x: 0, y: 0, width: 160, height: 60 }),
      expect.objectContaining({ id: b, text: 'B', x: 0, y: 200, locked: true }),
    ]);
    expect(summary.diagram?.connectors).toEqual([{ id: e, sourceId: a, targetId: b, label: 'next' }]);
  });

  it('is available to the model through read_canvas', () => {
    const { diagramId, a } = diagramWithTwoNodes();
    const [result] = ok({ name: 'read_canvas', args: { diagramId } });
    expect((result as { diagram: { objects: { id: string }[] } }).diagram.objects[0].id).toBe(a);
    expect(pastSteps()).toBe(0);
  });

  it('marks what the user has selected inside the Diagram', () => {
    const { diagramId, a } = diagramWithTwoNodes();
    store.getState().setActiveDiagramSelection({ diagramPath: [diagramId], nodeIds: [a], edgeIds: [], editingItemId: null });
    const summary = readCanvas(store, { diagramId });
    expect(summary.diagram?.objects.find((o) => o.id === a)?.selected).toBe(true);
  });

  it('rejects an id that is not a Diagram on the current Page', () => {
    expect(() => readCanvas(store, { diagramId: 'nope' })).toThrow(/no Diagram with id "nope"/);
  });
});

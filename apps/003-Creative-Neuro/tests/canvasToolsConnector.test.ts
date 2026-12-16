/**
 * #257 — Canvas Tools: Connectors on the Page (spec #248).
 * Public seam: `executeCanvasToolCalls` against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, type CanvasToolCall } from '../src/canvasTools/index.ts';

const store = useProjectStore;

function run(calls: CanvasToolCall[]) {
  return executeCanvasToolCalls(store, calls);
}

function okResult(batch: ReturnType<typeof run>, index: number) {
  const call = batch.results[index];
  if (call.status !== 'ok') throw new Error(`call ${index} failed: ${JSON.stringify(call)}`);
  return call.result;
}

function errorOf(batch: ReturnType<typeof run>) {
  expect(batch.ok).toBe(false);
  const failed = batch.results.find((r) => r.status === 'error');
  if (!failed || failed.status !== 'error') throw new Error(`expected an error: ${JSON.stringify(batch)}`);
  return failed.error;
}

function activePage() {
  const s = store.getState();
  return s.pages[s.activePageId];
}

const twoShapes: CanvasToolCall[] = [
  { name: 'create_shape', args: { text: 'Start', ref: 'a', x: 0, y: 0 } },
  { name: 'create_shape', args: { text: 'End', ref: 'b', x: 400, y: 0 } },
];

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

describe('#257 create_connector', () => {
  it('creates two Shapes and connects them in one batch, as one Undo step', () => {
    const edgesBefore = store.getState().edges;

    const batch = run([...twoShapes, { name: 'create_connector', args: { sourceId: 'a', targetId: 'b' } }]);

    expect(batch.ok).toBe(true);
    const a = okResult(batch, 0).id as string;
    const b = okResult(batch, 1).id as string;
    const id = okResult(batch, 2).id as string;
    const edge = store.getState().edges[id];
    expect([edge.source, edge.target]).toEqual([a, b]);
    expect(activePage().edgeIds).toContain(id);
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.getState().undo();
    expect(store.getState().edges).toEqual(edgesBefore);
    expect(store.getState().nodes[a]).toBeUndefined();
  });
});

describe('#257 create_connector: endpoints must exist on the current Page', () => {
  it('rejects a missing source, naming the end and the id, and leaves the canvas unchanged', () => {
    const before = store.getState();
    const error = errorOf(
      run([...twoShapes, { name: 'create_connector', args: { sourceId: 'ghost-1', targetId: 'b' } }])
    );
    expect(error).toMatch(/source/);
    expect(error).toContain('ghost-1');
    expect(store.getState().nodes).toBe(before.nodes);
    expect(store.getState().edges).toBe(before.edges);
  });

  it('rejects a missing target, naming the end and the id', () => {
    const error = errorOf(run([...twoShapes, { name: 'create_connector', args: { sourceId: 'a', targetId: 'ghost-2' } }]));
    expect(error).toMatch(/target/);
    expect(error).toContain('ghost-2');
  });

  it('rejects an object that is on another Page', () => {
    const { pages, activePageId, nodes } = store.getState();
    const otherNodeId = Object.values(pages)
      .filter((p) => p.id !== activePageId)
      .flatMap((p) => p.nodeIds)
      .find((id) => nodes[id]);
    expect(otherNodeId).toBeDefined();

    const error = errorOf(run([...twoShapes, { name: 'create_connector', args: { sourceId: 'a', targetId: otherNodeId } }]));
    expect(error).toMatch(/target/);
    expect(error).toContain(otherNodeId!);
  });
});

describe('#257 create_connector: defaults and options', () => {
  function connectorOf(batch: ReturnType<typeof run>, index = 2) {
    return store.getState().edges[okResult(batch, index).id as string];
  }

  it('unspecified properties match a Connector drawn with the Connector tool', () => {
    store.getState().setPageConnectorRouting('bezier');
    const batch = run([...twoShapes, { name: 'create_connector', args: { sourceId: 'a', targetId: 'b' } }]);
    const [a, b] = [okResult(batch, 0).id as string, okResult(batch, 1).id as string];
    const byTool = connectorOf(batch);

    const manualId = (store.getState().handleConnectorNodeClick(a), store.getState().handleConnectorNodeClick(b))!;
    const { id: _manual, ...manual } = store.getState().edges[manualId];
    const { id: _tool, ...tool } = byTool;

    expect(tool).toEqual(manual);
    expect(tool).toMatchObject({ type: 'bezier', sourceHandle: 'right', targetHandle: 'left' });
  });

  it('applies the given routing, Style, arrows and label', () => {
    const edge = connectorOf(
      run([
        ...twoShapes,
        {
          name: 'create_connector',
          args: {
            sourceId: 'a',
            targetId: 'b',
            routing: 'straight',
            style: { color: '#ef4444', width: 3, lineStyle: 'dashed' },
            arrowStart: true,
            arrowEnd: false,
            label: 'yes',
          },
        },
      ])
    );

    expect(edge.type).toBe('straight');
    expect(edge.data).toMatchObject({
      routingType: 'straight',
      color: '#ef4444',
      strokeWidth: 3,
      lineStyle: 'dashed',
      arrowStart: true,
      arrowEnd: false,
      label: 'yes',
      labelT: 0.5,
      labelPlacement: 'on-line',
    });
  });
});

describe('#257 update_connector', () => {
  /** Two Shapes plus a third, and a styled, labelled Connector a -> b. Returns their ids. */
  function setup() {
    const batch = run([
      ...twoShapes,
      { name: 'create_shape', args: { text: 'Below', ref: 'c', x: 0, y: 400 } },
      {
        name: 'create_connector',
        args: { sourceId: 'a', targetId: 'b', label: 'yes', style: { color: '#ef4444', lineStyle: 'dashed' }, ref: 'e' },
      },
    ]);
    store.temporal.getState().clear();
    const [a, b, c, e] = [0, 1, 2, 3].map((i) => okResult(batch, i).id as string);
    return { a, b, c, e };
  }
  const edge = (id: string) => store.getState().edges[id];

  it('changes only the given properties', () => {
    const { a, b, e } = setup();

    expect(run([{ name: 'update_connector', args: { id: e, routing: 'straight', style: { width: 4 } } }]).ok).toBe(true);

    expect(edge(e)).toMatchObject({ source: a, target: b, type: 'straight' });
    expect(edge(e).data).toMatchObject({
      routingType: 'straight',
      strokeWidth: 4,
      color: '#ef4444',
      lineStyle: 'dashed',
      label: 'yes',
    });
    expect(store.temporal.getState().pastStates).toHaveLength(1);
  });

  it('changes the label, and an empty label removes it', () => {
    const { e } = setup();
    run([{ name: 'update_connector', args: { id: e, label: 'no', arrowEnd: false } }]);
    expect(edge(e).data).toMatchObject({ label: 'no', arrowEnd: false });

    run([{ name: 'update_connector', args: { id: e, label: '' } }]);
    expect(edge(e).data?.label).toBeUndefined();
  });

  it('moves one end to another object and keeps the other end', () => {
    const { a, c, e } = setup();

    expect(run([{ name: 'update_connector', args: { id: e, targetId: c } }]).ok).toBe(true);

    expect(edge(e)).toMatchObject({ source: a, target: c, sourceHandle: 'bottom', targetHandle: 'top' });
    expect(edge(e).data?.label).toBe('yes');
  });

  it('rejects a new end that does not exist, naming the end and the id', () => {
    const { e } = setup();
    const before = edge(e);
    const error = errorOf(run([{ name: 'update_connector', args: { id: e, sourceId: 'ghost-3' } }]));
    expect(error).toMatch(/source/);
    expect(error).toContain('ghost-3');
    expect(edge(e)).toBe(before);
  });

  it('rejects an unknown Connector id', () => {
    expect(errorOf(run([{ name: 'update_connector', args: { id: 'edge-ghost', label: 'x' } }]))).toContain('edge-ghost');
  });
});

describe('#257 delete_connector', () => {
  it('deletes a Connector and keeps its ends; Undo brings it back', () => {
    const batch = run([...twoShapes, { name: 'create_connector', args: { sourceId: 'a', targetId: 'b' } }]);
    const [a, b, e] = [0, 1, 2].map((i) => okResult(batch, i).id as string);
    store.temporal.getState().clear();

    expect(run([{ name: 'delete_connector', args: { id: e } }]).ok).toBe(true);

    expect(store.getState().edges[e]).toBeUndefined();
    expect(activePage().edgeIds).not.toContain(e);
    expect(store.getState().nodes[a]).toBeDefined();
    expect(store.getState().nodes[b]).toBeDefined();

    store.getState().undo();
    expect(store.getState().edges[e]).toMatchObject({ source: a, target: b });
  });

  it('rejects an unknown Connector id', () => {
    expect(errorOf(run([{ name: 'delete_connector', args: { id: 'edge-ghost' } }]))).toContain('edge-ghost');
  });
});

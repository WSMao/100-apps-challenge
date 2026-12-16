/**
 * #258 — Canvas Tools: change and delete Page objects by ID, and the shared Lock check (spec #248).
 * Public seam: `executeCanvasToolCalls` against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, type CanvasToolCall } from '../src/canvasTools/index.ts';

const store = useProjectStore;

function run(...calls: CanvasToolCall[]) {
  return executeCanvasToolCalls(store, calls);
}

function errorOf(...calls: CanvasToolCall[]): string {
  const batch = run(...calls);
  expect(batch.ok).toBe(false);
  const failed = batch.results.find((r) => r.status === 'error');
  if (!failed || failed.status !== 'error') throw new Error(`expected an error, got ${JSON.stringify(batch)}`);
  return failed.error;
}

/** Starts every test on a fresh, empty Page with no Undo history. */
function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
}

function shape(label: string, extra: Record<string, unknown> = {}): string {
  return store.getState().addNode({
    type: 'shape',
    position: { x: 10, y: 20 },
    width: 160,
    height: 60,
    data: { label, shapeType: 'rounded', backgroundColor: '#ffffff', fontSize: 14 },
    ...extra,
  });
}

const node = (id: string) => store.getState().nodes[id];

describe('#258 update_object', () => {
  beforeEach(freshPage);

  it('changes only the text and keeps every other property', () => {
    const id = shape('Old');
    const before = node(id);

    const batch = run({ name: 'update_object', args: { id, text: 'New' } });

    expect(batch.ok).toBe(true);
    const after = node(id);
    expect(after.data.label).toBe('New');
    expect({ ...after.data, label: 'Old' }).toEqual(before.data);
    expect(after.position).toEqual(before.position);
    expect([after.width, after.height]).toEqual([before.width, before.height]);
  });

  it('rejects an id that is not on the current Page and says so', () => {
    expect(errorOf({ name: 'update_object', args: { id: 'nope', text: 'x' } })).toMatch(/no object with id "nope" on the current Page/);
  });

  it('moves, resizes and restyles; unspecified Style fields keep their values', () => {
    const id = shape('Box');

    const batch = run({
      name: 'update_object',
      args: { id, x: 300, y: -40, width: 220, height: 90, shape: 'diamond', style: { borderColor: '#b45309', textColor: '#111827' } },
    });

    expect(batch.ok).toBe(true);
    const after = node(id);
    expect(after.position).toEqual({ x: 300, y: -40 });
    expect([after.width, after.height]).toEqual([220, 90]);
    expect(after.data).toMatchObject({
      shapeType: 'diamond',
      borderColor: '#b45309',
      color: '#111827',
      backgroundColor: '#ffffff',
      fontSize: 14,
      label: 'Box',
    });
  });

  it('x and y are Page coordinates, also for an object inside a Frame', () => {
    const frame = store.getState().addNode({ type: 'frame', position: { x: 100, y: 200 }, width: 400, height: 300, data: { label: 'F' } });
    const child = shape('Child', { parentId: frame, position: { x: 10, y: 10 } });

    expect(run({ name: 'update_object', args: { id: child, x: 150, y: 260 } }).ok).toBe(true);

    expect(node(child).parentId).toBe(frame);
    expect(node(child).position).toEqual({ x: 50, y: 60 });
  });

  it('sets a Frame\'s title with title, as update_diagram_frame does; text is for other objects', () => {
    const frame = store.getState().addNode({ type: 'frame', position: { x: 0, y: 0 }, width: 400, height: 300, data: { label: 'F', title: 'F' } });
    const box = shape('Box');

    expect(run({ name: 'update_object', args: { id: frame, title: 'Ideas' } }).ok).toBe(true);
    expect(node(frame).data).toMatchObject({ title: 'Ideas', label: 'Ideas' });

    expect(errorOf({ name: 'update_object', args: { id: frame, text: 'x' } })).toMatch(/"title"/);
    expect(errorOf({ name: 'update_object', args: { id: box, title: 'x' } })).toMatch(/only a Frame has a title/);
  });

  it('rejects an outline for an object that is not a Shape', () => {
    const text = store.getState().addNode({ type: 'text', data: { label: 'T' } });
    expect(errorOf({ name: 'update_object', args: { id: text, shape: 'circle' } })).toMatch(/only a Shape has an outline/);
  });

  it('rejects a size that is not positive', () => {
    const id = shape('Box');
    expect(errorOf({ name: 'update_object', args: { id, width: 0 } })).toMatch(/"width" must be greater than 0/);
  });

  it('a change is one Undo step', () => {
    const id = shape('Box');
    store.temporal.getState().clear();

    run({ name: 'update_object', args: { id, text: 'New', x: 500 } });
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.getState().undo();
    expect(node(id).data.label).toBe('Box');
    expect(node(id).position).toEqual({ x: 10, y: 20 });
  });
});

describe('#258 Lock', () => {
  beforeEach(freshPage);

  function lockedFrameWithChild() {
    const outer = store.getState().addNode({ type: 'frame', position: { x: 0, y: 0 }, width: 600, height: 400, data: { label: 'Outer' } });
    const inner = store.getState().addNode({ type: 'frame', parentId: outer, position: { x: 20, y: 20 }, width: 300, height: 200, data: { label: 'Inner' } });
    const child = shape('Child', { parentId: inner, position: { x: 10, y: 10 } });
    store.getState().setNodeLocked(outer, true);
    store.temporal.getState().clear();
    return { outer, inner, child };
  }

  it('rejects changing a locked object and names it', () => {
    const id = shape('Fixed');
    store.getState().setNodeLocked(id, true);
    const before = store.getState().nodes;

    const error = errorOf({ name: 'update_object', args: { id, text: 'Changed' } });

    expect(error).toMatch(new RegExp(`"${id}" \\("Fixed"\\) is locked`));
    expect(store.getState().nodes).toBe(before);
  });

  it('rejects moving an object inside a locked Frame, also through a nested Frame, and names the Frame', () => {
    const { outer, inner, child } = lockedFrameWithChild();

    const error = errorOf({ name: 'update_object', args: { id: child, x: 500 } });
    expect(error).toMatch(new RegExp(`inside the locked Frame "${outer}" \\("Outer"\\)`));
    expect(errorOf({ name: 'update_object', args: { id: inner, width: 320 } })).toMatch(/locked Frame/);
  });

  it('can lock an object but not unlock it', () => {
    const id = shape('Box');
    expect(run({ name: 'update_object', args: { id, locked: true } }).ok).toBe(true);
    expect(node(id).locked).toBe(true);

    expect(errorOf({ name: 'update_object', args: { id, locked: false } })).toMatch(/is locked/);
    expect(node(id).locked).toBe(true);
  });

  it('a rejected call rolls back the whole batch', () => {
    const id = shape('Fixed');
    store.getState().setNodeLocked(id, true);
    store.temporal.getState().clear();
    const before = store.getState();

    const batch = run(
      { name: 'create_shape', args: { text: 'Start' } },
      { name: 'update_object', args: { id, text: 'Changed' } }
    );

    expect(batch.results.map((r) => r.status)).toEqual(['rolledBack', 'error']);
    expect(store.getState().nodes).toBe(before.nodes);
    expect(store.getState().pages).toBe(before.pages);
    expect(store.temporal.getState().pastStates).toHaveLength(0);
  });
});

describe('#258 delete_objects', () => {
  beforeEach(freshPage);

  const page = () => store.getState().pages[store.getState().activePageId];

  it('deletes the objects and the Connectors attached to them, like a manual Delete', () => {
    const a = shape('A');
    const b = shape('B');
    const c = shape('C');
    const ab = store.getState().addEdge({ source: a, target: b });
    const bc = store.getState().addEdge({ source: b, target: c });

    const batch = run({ name: 'delete_objects', args: { ids: [a] } });

    expect(batch.ok).toBe(true);
    expect(node(a)).toBeUndefined();
    expect(page().nodeIds).toEqual([b, c]);
    expect(store.getState().edges[ab]).toBeUndefined();
    expect(page().edgeIds).toEqual([bc]);
  });

  it('keeps the children of a deleted Frame where they were on the Page', () => {
    const frame = store.getState().addNode({ type: 'frame', position: { x: 100, y: 200 }, width: 400, height: 300, data: { label: 'F' } });
    const child = shape('Child', { parentId: frame, position: { x: 10, y: 20 } });

    expect(run({ name: 'delete_objects', args: { ids: [frame] } }).ok).toBe(true);

    expect(node(frame)).toBeUndefined();
    expect(node(child).parentId).toBeUndefined();
    expect(node(child).position).toEqual({ x: 110, y: 220 });
  });

  it('dissolves a Logical Group left with a single member', () => {
    const a = shape('A');
    const b = shape('B');
    const c = shape('C');
    const d = shape('D');
    store.getState().setSelectedNodes([a, b]);
    const pair = store.getState().groupSelectedNodes()!;
    store.getState().setSelectedNodes([c, d]);
    const other = store.getState().groupSelectedNodes()!;
    store.getState().setGroupStyle(pair, { backgroundColor: '#fde68a' });
    store.getState().setGroupStyle(other, { backgroundColor: '#bfdbfe' });

    expect(run({ name: 'delete_objects', args: { ids: [a, c, d] } }).ok).toBe(true);

    expect(node(b).groupId).toBeUndefined();
    expect(node(b).data.groupId).toBeUndefined();
    expect(page().groupStyles?.[pair]).toBeUndefined();
    expect(page().groupStyles?.[other]).toBeUndefined();
  });

  it('rejects a missing id, a locked object and an object inside a locked Frame, deleting nothing', () => {
    const a = shape('A');
    const fixed = shape('Fixed');
    store.getState().setNodeLocked(fixed, true);
    const frame = store.getState().addNode({ type: 'frame', position: { x: 0, y: 0 }, width: 400, height: 300, data: { label: 'F' } });
    const child = shape('Child', { parentId: frame });
    store.getState().setNodeLocked(frame, true);
    const before = store.getState().nodes;

    expect(errorOf({ name: 'delete_objects', args: { ids: [a, 'nope'] } })).toMatch(/no object with id "nope"/);
    expect(errorOf({ name: 'delete_objects', args: { ids: [a, fixed] } })).toMatch(/"Fixed"\) is locked \(cannot delete it\)/);
    expect(errorOf({ name: 'delete_objects', args: { ids: [child] } })).toMatch(/inside the locked Frame/);
    expect(store.getState().nodes).toBe(before);
  });

  it('a delete is one Undo step that brings everything back', () => {
    const a = shape('A');
    const b = shape('B');
    const ab = store.getState().addEdge({ source: a, target: b });
    store.temporal.getState().clear();
    const before = store.getState();

    run({ name: 'delete_objects', args: { ids: [a, b] } });
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.getState().undo();
    expect(store.getState().nodes).toEqual(before.nodes);
    expect(store.getState().edges[ab]).toBeDefined();
    expect(page().nodeIds).toEqual([a, b]);
  });
});

describe('#258 Lock on Connector tools', () => {
  beforeEach(freshPage);

  it('rejects changing or deleting a Connector whose end object, or its Frame, is locked', () => {
    const fixed = shape('Fixed');
    const free = shape('Free');
    const frame = store.getState().addNode({ type: 'frame', position: { x: 0, y: 0 }, width: 400, height: 300, data: { label: 'Box' } });
    const child = shape('Child', { parentId: frame });
    const toFixed = store.getState().addEdge({ source: free, target: fixed });
    const toChild = store.getState().addEdge({ source: free, target: child });
    store.getState().setNodeLocked(fixed, true);
    store.getState().setNodeLocked(frame, true);
    const before = store.getState().edges;

    expect(errorOf({ name: 'update_connector', args: { id: toFixed, label: 'x' } })).toMatch(
      new RegExp(`Connector "${toFixed}".*target "${fixed}" \\("Fixed"\\) is locked`)
    );
    expect(errorOf({ name: 'delete_connector', args: { id: toChild } })).toMatch(
      new RegExp(`target "${child}" \\("Child"\\) is inside the locked Frame "${frame}"`)
    );
    expect(store.getState().edges).toBe(before);
  });

  it('a Connector between unlocked objects can still be changed', () => {
    const a = shape('A');
    const b = shape('B');
    const ab = store.getState().addEdge({ source: a, target: b });
    expect(run({ name: 'update_connector', args: { id: ab, label: 'ok' } }).ok).toBe(true);
  });
});

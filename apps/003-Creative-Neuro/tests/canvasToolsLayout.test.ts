/**
 * #259 — Canvas Tools: move, resize, align, distribute, Z-Order and Page Auto Layout (spec #248).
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

function shape(label: string, x: number, y: number, extra: Record<string, unknown> = {}): string {
  return store.getState().addNode({
    type: 'shape',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label, shapeType: 'rounded' },
    ...extra,
  });
}

const node = (id: string) => store.getState().nodes[id];
const pastSteps = () => store.temporal.getState().pastStates.length;

describe('#259 move_objects', () => {
  beforeEach(freshPage);

  it('moves and resizes several objects in one call, as one Undo step', () => {
    const a = shape('A', 0, 0);
    const b = shape('B', 200, 0);
    store.temporal.getState().clear();

    const batch = run({
      name: 'move_objects',
      args: {
        objects: [
          { id: a, x: 50, y: 60, width: 120 },
          { id: b, dx: 10, dy: -20, height: 80 },
        ],
      },
    });

    expect(batch.ok).toBe(true);
    expect(node(a).position).toEqual({ x: 50, y: 60 });
    expect([node(a).width, node(a).height]).toEqual([120, 50]);
    expect(node(b).position).toEqual({ x: 210, y: -20 });
    expect([node(b).width, node(b).height]).toEqual([100, 80]);
    expect(pastSteps()).toBe(1);

    store.getState().undo();
    expect(node(a).position).toEqual({ x: 0, y: 0 });
    expect(node(b).height).toBe(50);
  });

  it('rejects a locked object, moves nothing and says why', () => {
    const a = shape('A', 0, 0);
    const b = shape('Pinned', 200, 0);
    store.getState().setNodeLocked(b, true);

    const error = errorOf({ name: 'move_objects', args: { objects: [{ id: a, dx: 5 }, { id: b, dx: 5 }] } });

    expect(error).toMatch(/"Pinned"\) is locked \(cannot move it\)/);
    expect(node(a).position).toEqual({ x: 0, y: 0 });
    expect(node(b).position).toEqual({ x: 200, y: 0 });
  });

  it('takes x / y in Page coordinates for an object inside a Frame', () => {
    const frame = store.getState().addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300, data: { label: 'F', title: 'F' } });
    const child = shape('Child', 20, 30, { parentId: frame });

    const batch = run({ name: 'move_objects', args: { objects: [{ id: child, x: 150, y: 180 }] } });

    expect(batch.ok).toBe(true);
    expect(node(child).position).toEqual({ x: 50, y: 80 });
  });
});

describe('#259 align_objects', () => {
  beforeEach(freshPage);

  it('aligns the given objects to the left edge without touching the selection', () => {
    const a = shape('A', 40, 0);
    const b = shape('B', 10, 100, { width: 200 });
    const c = shape('C', 90, 200);
    const other = shape('Other', 300, 300);
    store.getState().setSelectedNodes([other]);

    const batch = run({ name: 'align_objects', args: { ids: [a, b, c], alignment: 'left' } });

    expect(batch.ok).toBe(true);
    expect([a, b, c].map((id) => node(id).position)).toEqual([
      { x: 10, y: 0 },
      { x: 10, y: 100 },
      { x: 10, y: 200 },
    ]);
    expect(node(other).position).toEqual({ x: 300, y: 300 });
    expect(store.getState().selectedNodeIds).toEqual([other]);
  });

  it('gives the same result as the manual align for every alignment', () => {
    const layout = () => [shape('A', 40, 0), shape('B', 10, 100, { width: 200 }), shape('C', 90, 230, { height: 90 })];
    const cases = [
      ['center', 'align-center-h'],
      ['right', 'align-right'],
      ['top', 'align-top'],
      ['middle', 'align-center-v'],
      ['bottom', 'align-bottom'],
      ['distribute_horizontally', 'distribute-h'],
      ['distribute_vertically', 'distribute-v'],
    ] as const;
    for (const [alignment, manual] of cases) {
      freshPage();
      const manualIds = layout();
      store.getState().setSelectedNodes(manualIds);
      store.getState().alignSelectedNodes(manual);
      const expected = manualIds.map((id) => node(id).position);

      freshPage();
      const ids = layout();
      expect(run({ name: 'align_objects', args: { ids, alignment } }).ok).toBe(true);
      expect(ids.map((id) => node(id).position), alignment).toEqual(expected);
    }
  });

  it('spaces objects evenly between the outermost two', () => {
    const a = shape('A', 0, 0);
    const b = shape('B', 130, 0);
    const c = shape('C', 400, 0);

    expect(run({ name: 'align_objects', args: { ids: [a, b, c], alignment: 'distribute_horizontally' } }).ok).toBe(true);

    expect(node(b).position).toEqual({ x: 200, y: 0 });
  });

  it('needs two objects to align and three to distribute', () => {
    const a = shape('A', 0, 0);
    const b = shape('B', 100, 0);
    expect(errorOf({ name: 'align_objects', args: { ids: [a], alignment: 'left' } })).toMatch(/at least 2/);
    expect(errorOf({ name: 'align_objects', args: { ids: [a, b], alignment: 'distribute_vertically' } })).toMatch(/at least 3/);
  });

  it('rejects a locked object and moves nothing', () => {
    const a = shape('A', 40, 0);
    const b = shape('Pinned', 10, 100);
    store.getState().setNodeLocked(b, true);

    expect(errorOf({ name: 'align_objects', args: { ids: [a, b], alignment: 'left' } })).toMatch(/"Pinned"\) is locked \(cannot move it\)/);
    expect(node(a).position).toEqual({ x: 40, y: 0 });
  });
});

describe('#259 set_z_order', () => {
  beforeEach(freshPage);

  /** Page objects from back to front. */
  const stacking = (ids: string[]) =>
    [...ids].sort((x, y) => (node(x).zIndex ?? 0) - (node(y).zIndex ?? 0)).map((id) => node(id).data.label);

  function stack() {
    return ['A', 'B', 'C', 'D'].map((label, i) => shape(label, i * 20, 0, { zIndex: i + 1 }));
  }

  it('moves objects to the front, to the back, one step forward and one step backward', () => {
    const ids = stack();
    const [a, b, c, d] = ids;

    expect(run({ name: 'set_z_order', args: { ids: [a], order: 'front' } }).ok).toBe(true);
    expect(stacking(ids)).toEqual(['B', 'C', 'D', 'A']);

    expect(run({ name: 'set_z_order', args: { ids: [d], order: 'back' } }).ok).toBe(true);
    expect(stacking(ids)).toEqual(['D', 'B', 'C', 'A']);

    expect(run({ name: 'set_z_order', args: { ids: [b], order: 'forward' } }).ok).toBe(true);
    expect(stacking(ids)).toEqual(['D', 'C', 'B', 'A']);

    expect(run({ name: 'set_z_order', args: { ids: [c], order: 'backward' } }).ok).toBe(true);
    expect(stacking(ids)).toEqual(['C', 'D', 'B', 'A']);
  });

  it('rejects a locked object', () => {
    const [a] = stack();
    store.getState().setNodeLocked(a, true);
    expect(errorOf({ name: 'set_z_order', args: { ids: [a], order: 'front' } })).toMatch(/"A"\) is locked/);
    expect(node(a).zIndex).toBe(1);
  });
});

describe('#259 auto_layout_page', () => {
  beforeEach(freshPage);

  const page = () => store.getState().pages[store.getState().activePageId];

  /** Three connected shapes and one unconnected one, scattered. */
  function scattered() {
    const a = shape('A', 400, 400);
    const b = shape('B', 50, 700);
    const c = shape('C', 900, 20);
    const lone = shape('Lone', -300, 900);
    store.getState().addEdge({ source: a, target: b });
    store.getState().addEdge({ source: a, target: c });
    return [a, b, c, lone];
  }

  it('saves direction, spacing and scope as Page settings and lays out the Page like the manual Auto button', () => {
    const manualIds = scattered();
    store.getState().setPageLayoutDirection('LR');
    store.getState().setPageLayoutSpacing('spacious');
    store.getState().setPageFloatingLayout('gather');
    store.getState().autoLayoutPage();
    const expected = manualIds.map((id) => node(id).position);

    freshPage();
    const ids = scattered();
    store.temporal.getState().clear();
    const batch = run({ name: 'auto_layout_page', args: { direction: 'LR', spacing: 'spacious', scope: 'gather' } });

    expect(batch.ok).toBe(true);
    expect(ids.map((id) => node(id).position)).toEqual(expected);
    expect(page()).toMatchObject({ layoutDirection: 'LR', layoutSpacing: 'spacious', floatingLayout: 'gather' });
    expect(pastSteps()).toBe(1);

    store.getState().undo();
    expect(node(ids[0]).position).toEqual({ x: 400, y: 400 });
    expect(page().layoutDirection).toBeUndefined();
  });

  it('names the Floating Object settings as in the GLOSSARY: leave or gather', () => {
    expect(run({ name: 'auto_layout_page', args: { scope: 'leave' } }).ok).toBe(true);
    expect(page().floatingLayout).toBe('leave');
    expect(errorOf({ name: 'auto_layout_page', args: { scope: 'all' } })).toMatch(/scope/);
  });

  it('without arguments uses the Page settings it already has', () => {
    const manualIds = scattered();
    store.getState().autoLayoutPage();
    const expected = manualIds.map((id) => node(id).position);

    freshPage();
    const ids = scattered();
    expect(run({ name: 'auto_layout_page', args: {} }).ok).toBe(true);
    expect(ids.map((id) => node(id).position)).toEqual(expected);
  });

  it('keeps locked objects, and objects inside a locked Frame, in place and reports why', () => {
    const [a, b] = scattered();
    store.getState().setNodeLocked(b, true);
    const frame = store.getState().addNode({ type: 'frame', position: { x: 1500, y: 1500 }, width: 400, height: 300, data: { label: 'Box', title: 'Box' } });
    const inside = shape('Inside', 20, 30, { parentId: frame });
    const other = shape('Other', 10, 250, { parentId: frame });
    store.getState().addEdge({ source: inside, target: other });
    store.getState().setNodeLocked(frame, true);

    const batch = run({ name: 'auto_layout_page', args: { direction: 'LR' } });

    expect(batch.ok).toBe(true);
    expect(node(b).position).toEqual({ x: 50, y: 700 });
    expect(node(frame).position).toEqual({ x: 1500, y: 1500 });
    expect(node(inside).position).toEqual({ x: 20, y: 30 });
    expect(node(other).position).toEqual({ x: 10, y: 250 });
    expect(node(a).position).not.toEqual({ x: 400, y: 400 });
    const result = batch.results[0];
    if (result.status !== 'ok') throw new Error('expected ok');
    expect(result.result.keptInPlace).toEqual(
      expect.arrayContaining([
        { id: b, reason: expect.stringMatching(/"B"\) is locked/) },
        { id: inside, reason: expect.stringMatching(/inside the locked Frame/) },
      ])
    );
  });

  it('a change of settings alone (nothing to move) is still one Undo step', () => {
    const batch = run({ name: 'auto_layout_page', args: { direction: 'RL', spacing: 'compact' } });

    expect(batch.ok).toBe(true);
    expect(page()).toMatchObject({ layoutDirection: 'RL', layoutSpacing: 'compact' });
    expect(pastSteps()).toBe(1);

    store.getState().undo();
    expect(page().layoutDirection).toBeUndefined();
    expect(page().layoutSpacing).toBeUndefined();
  });
});

describe('#259 a layout batch', () => {
  beforeEach(freshPage);

  it('creates, moves, aligns and restacks by temporary refs as one Undo step; Redo brings it back', () => {
    const batch = run(
      { name: 'create_shape', args: { ref: 'a', x: 0, y: 0, text: 'A' } },
      { name: 'create_shape', args: { ref: 'b', x: 300, y: 40, text: 'B' } },
      { name: 'move_objects', args: { objects: [{ id: 'b', dy: 100 }] } },
      { name: 'align_objects', args: { ids: ['a', 'b'], alignment: 'left' } },
      { name: 'set_z_order', args: { ids: ['a'], order: 'front' } }
    );

    expect(batch.ok).toBe(true);
    const [a, b] = batch.results.slice(0, 2).map((r) => (r.status === 'ok' ? (r.result.id as string) : ''));
    expect(node(b).position).toEqual({ x: 0, y: 140 });
    expect(node(a).zIndex!).toBeGreaterThan(node(b).zIndex ?? 0);
    expect(pastSteps()).toBe(1);

    store.getState().undo();
    expect(node(a)).toBeUndefined();
    store.getState().redo();
    expect(node(b).position).toEqual({ x: 0, y: 140 });
  });
});


describe('#248 review: a named Logical Group member brings its whole group, like a manual selection', () => {
  beforeEach(freshPage);

  function group(...ids: string[]) {
    return store.getState().groupNodes(ids);
  }

  it('move_objects moves every member of the group by the same offset', () => {
    const a = shape('A', 0, 0);
    const b = shape('B', 200, 0);
    const outsider = shape('C', 400, 0);
    group(a, b);

    const batch = run({ name: 'move_objects', args: { objects: [{ id: a, x: 10, y: 30 }] } });

    expect(batch.ok).toBe(true);
    expect(node(a).position).toEqual({ x: 10, y: 30 });
    expect(node(b).position).toEqual({ x: 210, y: 30 });
    expect(node(outsider).position).toEqual({ x: 400, y: 0 });
  });

  it('move_objects is rejected when another member of the group is locked', () => {
    const a = shape('A', 0, 0);
    const b = shape('Pinned', 200, 0);
    group(a, b);
    store.getState().setNodeLocked(b, true);

    expect(errorOf({ name: 'move_objects', args: { objects: [{ id: a, dx: 5 }] } })).toMatch(/"Pinned"\) is locked/);
    expect(node(a).position).toEqual({ x: 0, y: 0 });
  });

  it('align_objects aligns every member of a named group', () => {
    const a = shape('A', 50, 0);
    const b = shape('B', 80, 100);
    const c = shape('C', 10, 200);
    group(a, b);

    expect(run({ name: 'align_objects', args: { ids: [a, c], alignment: 'left' } }).ok).toBe(true);

    expect([node(a).position.x, node(b).position.x, node(c).position.x]).toEqual([10, 10, 10]);
  });

  it('set_z_order restacks every member of a named group', () => {
    const [a, b, c] = ['A', 'B', 'C'].map((label, i) => shape(label, i * 20, 0, { zIndex: i + 1 }));
    group(a, b);

    expect(run({ name: 'set_z_order', args: { ids: [a], order: 'front' } }).ok).toBe(true);

    expect(node(c).zIndex).toBeLessThan(node(a).zIndex ?? 0);
    expect(node(c).zIndex).toBeLessThan(node(b).zIndex ?? 0);
  });

  it('set_z_order is rejected when another member of the group is locked', () => {
    const [a, b] = ['A', 'Pinned'].map((label, i) => shape(label, i * 20, 0, { zIndex: i + 1 }));
    group(a, b);
    store.getState().setNodeLocked(b, true);

    expect(errorOf({ name: 'set_z_order', args: { ids: [a], order: 'front' } })).toMatch(/"Pinned"\) is locked/);
  });

  it('update_object moving a member moves the whole group by the same offset', () => {
    const a = shape('A', 0, 0);
    const b = shape('B', 200, 0);
    group(a, b);

    expect(run({ name: 'update_object', args: { id: a, x: 30, y: 40 } }).ok).toBe(true);

    expect(node(a).position).toEqual({ x: 30, y: 40 });
    expect(node(b).position).toEqual({ x: 230, y: 40 });
  });

  it('update_object changing only text leaves the other members alone', () => {
    const a = shape('A', 0, 0);
    const b = shape('B', 200, 0);
    group(a, b);
    store.getState().setNodeLocked(b, true);

    expect(run({ name: 'update_object', args: { id: a, text: 'A2' } }).ok).toBe(true);
    expect(node(a).data.label).toBe('A2');
    expect(node(b).position).toEqual({ x: 200, y: 0 });
  });
});

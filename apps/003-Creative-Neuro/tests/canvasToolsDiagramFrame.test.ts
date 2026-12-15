/**
 * #262 — Canvas Tools: Frames (subgraphs) inside a Diagram and the Diagram's Auto Layout with
 * options (spec #248). Public seams: `executeCanvasToolCalls` and `readCanvas` against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, readCanvas, type CanvasToolCall } from '../src/canvasTools/index.ts';
import type { DiagramDocument, NeuroNode } from '../src/types/index.ts';
import { parseMermaid, validateFlowchartMermaidSyntax } from '../src/engine/index.ts';

const store = useProjectStore;

function run(...calls: CanvasToolCall[]) {
  return executeCanvasToolCalls(store, calls);
}

function ok(...calls: CanvasToolCall[]) {
  const batch = run(...calls);
  expect(batch).toMatchObject({ ok: true });
  return batch.results.map((r) => (r.status === 'ok' ? (r.result as Record<string, unknown>) : {}));
}

function errorOf(...calls: CanvasToolCall[]): string {
  const batch = run(...calls);
  expect(batch.ok).toBe(false);
  const failed = batch.results.find((r) => r.status === 'error');
  if (!failed || failed.status !== 'error') throw new Error(`expected an error, got ${JSON.stringify(batch)}`);
  return failed.error;
}

function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
}

const doc = (diagramId: string) => store.getState().nodes[diagramId].data.diagram as DiagramDocument;
const inner = (diagramId: string, id: string) => doc(diagramId).nodes.find((n) => n.id === id) as NeuroNode;
const pastSteps = () => store.temporal.getState().pastStates.length;

/** A Diagram with nodes A (40,40), B (40,200) and C (400,40), A → B, and no Undo history. */
function diagramWithNodes() {
  const [{ id: diagramId }, { id: a }, { id: b }, { id: c }] = ok(
    { name: 'create_diagram', args: { ref: 'd', width: 900, height: 600 } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'A', x: 40, y: 40 } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'B', x: 40, y: 200 } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'C', x: 400, y: 40 } }
  );
  ok({ name: 'create_diagram_connector', args: { diagramId: diagramId as string, sourceId: a as string, targetId: b as string } });
  store.temporal.getState().clear();
  return { diagramId: diagramId as string, a: a as string, b: b as string, c: c as string };
}

/** Each Mermaid subgraph's title and member labels, parsed from the Diagram's synced Mermaid text. */
function mermaidSubgraphs(diagramId: string) {
  const code = doc(diagramId).mermaidCode ?? '';
  expect(validateFlowchartMermaidSyntax(code)).toBeNull();
  const parsed = parseMermaid(code);
  const labelOf = (id: string) => parsed.nodes.find((n) => n.id === id)?.label ?? parsed.subgraphs.find((s) => s.id === id)?.title;
  return parsed.subgraphs.map((sub) => ({ title: sub.title, members: sub.nodeIds.map(labelOf).sort() }));
}

describe('#262 create_diagram_frame', () => {
  beforeEach(freshPage);

  it('wraps the given nodes in a new Frame, and the Mermaid text gets a subgraph with them', () => {
    const { diagramId, a, b, c } = diagramWithNodes();
    const [{ id: frameId }] = ok({ name: 'create_diagram_frame', args: { diagramId, title: 'Login', memberIds: [a, b] } });

    const frame = inner(diagramId, frameId as string);
    expect(frame).toMatchObject({ type: 'frame', data: { title: 'Login', label: 'Login' } });
    expect(inner(diagramId, a).parentId).toBe(frameId);
    expect(inner(diagramId, b).parentId).toBe(frameId);
    expect(inner(diagramId, c).parentId).toBeUndefined();

    expect(mermaidSubgraphs(diagramId)).toEqual([{ title: 'Login', members: ['A', 'B'] }]);
  });
});

describe('#262 move_to_diagram_frame', () => {
  beforeEach(freshPage);

  it('puts a node far outside into a Frame: it is moved inside (Page move_to_frame rules) and joins the subgraph', () => {
    const { diagramId, a, c } = diagramWithNodes();
    const [{ id: frameId }] = ok({ name: 'create_diagram_frame', args: { diagramId, title: 'G', memberIds: [a] } });
    ok({ name: 'move_to_diagram_frame', args: { diagramId, ids: [c], frameId } });

    const read = readCanvas(store, { diagramId }).diagram!;
    const frame = read.objects.find((o) => o.id === frameId)!;
    const moved = read.objects.find((o) => o.id === c)!;
    expect(moved.frameId).toBe(frameId);
    expect(moved.x).toBeGreaterThanOrEqual(frame.x);
    expect(moved.x + moved.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(moved.y + moved.height).toBeLessThanOrEqual(frame.y + frame.height);
    expect(mermaidSubgraphs(diagramId)).toEqual([{ title: 'G', members: ['A', 'C'] }]);
  });

  it('takes a node out of every Frame; it no longer lies over the Frame and leaves the subgraph', () => {
    const { diagramId, a, b } = diagramWithNodes();
    const [{ id: frameId }] = ok({ name: 'create_diagram_frame', args: { diagramId, title: 'G', memberIds: [a, b] } });
    ok({ name: 'move_to_diagram_frame', args: { diagramId, ids: [b] } });

    const read = readCanvas(store, { diagramId }).diagram!;
    const frame = read.objects.find((o) => o.id === frameId)!;
    const out = read.objects.find((o) => o.id === b)!;
    expect(out.frameId).toBeUndefined();
    expect(out.x).toBeGreaterThanOrEqual(frame.x + frame.width);
    expect(mermaidSubgraphs(diagramId)).toEqual([{ title: 'G', members: ['A'] }]);
  });

  it('rejects putting a Frame into itself or into a Frame inside it', () => {
    const { diagramId, a } = diagramWithNodes();
    const [{ id: outer }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });
    const [{ id: innerFrame }] = ok({ name: 'create_diagram_frame', args: { diagramId, x: 500, y: 300, width: 200, height: 150 } });
    ok({ name: 'move_to_diagram_frame', args: { diagramId, ids: [innerFrame], frameId: outer } });
    expect(errorOf({ name: 'move_to_diagram_frame', args: { diagramId, ids: [outer], frameId: innerFrame } })).toMatch(/inside it/);
    expect(errorOf({ name: 'move_to_diagram_frame', args: { diagramId, ids: [outer], frameId: outer } })).toMatch(/cannot go into/);
  });
});

describe('#262 read_canvas with diagramId lists the Frames and their members', () => {
  beforeEach(freshPage);

  it('reports each Frame with its title, direct members and own layout direction', () => {
    const { diagramId, a, b } = diagramWithNodes();
    const [{ id: frameId }] = ok({ name: 'create_diagram_frame', args: { diagramId, title: 'Login', memberIds: [a, b] } });
    ok({ name: 'update_diagram_frame', args: { diagramId, id: frameId, direction: 'LR' } });

    expect(readCanvas(store, { diagramId }).diagram!.frames).toEqual([
      { id: frameId, title: 'Login', memberIds: [a, b], direction: 'LR' },
    ]);
  });
});

describe('#262 update_diagram_frame / delete_diagram_frame', () => {
  beforeEach(freshPage);

  it('renames the Frame, and the subgraph title follows', () => {
    const { diagramId, a } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, title: 'Old', memberIds: [a] } });
    ok({ name: 'update_diagram_frame', args: { diagramId, id, title: 'New' } });
    expect(mermaidSubgraphs(diagramId)).toEqual([{ title: 'New', members: ['A'] }]);
  });

  it('moving the Frame carries its members; resizing it takes in objects now inside its outline', () => {
    const { diagramId, a, c } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });
    const before = readCanvas(store, { diagramId }).diagram!.objects;
    const frameBefore = before.find((o) => o.id === id)!;
    ok({ name: 'update_diagram_frame', args: { diagramId, id, x: frameBefore.x + 10, y: frameBefore.y + 20 } });
    const movedA = readCanvas(store, { diagramId }).diagram!.objects.find((o) => o.id === a)!;
    expect([movedA.x, movedA.y]).toEqual([50, 60]);

    ok({ name: 'update_diagram_frame', args: { diagramId, id, width: 600 } });
    expect(readCanvas(store, { diagramId }).diagram!.frames[0].memberIds.sort()).toEqual([a, c].sort());
  });

  it('update_diagram_node resizing a Frame takes in and lets go of objects like update_diagram_frame', () => {
    const { diagramId, a, c } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });

    ok({ name: 'update_diagram_node', args: { diagramId, id, width: 600 } });
    expect(readCanvas(store, { diagramId }).diagram!.frames[0].memberIds.sort()).toEqual([a, c].sort());

    ok({ name: 'update_diagram_node', args: { diagramId, id, width: 20, height: 20 } });
    expect(readCanvas(store, { diagramId }).diagram!.frames[0].memberIds).toEqual([]);
  });

  it('folds and unfolds the Frame', () => {
    const { diagramId, a } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });
    ok({ name: 'update_diagram_frame', args: { diagramId, id, folded: true } });
    expect(readCanvas(store, { diagramId }).diagram!.frames[0]).toMatchObject({ id, folded: true });
    ok({ name: 'update_diagram_frame', args: { diagramId, id, folded: false } });
    expect(readCanvas(store, { diagramId }).diagram!.frames[0].folded).toBeUndefined();
  });

  it('deletes the Frame and keeps its members (no subgraph left), or deletes them too with withContents', () => {
    const { diagramId, a, b } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });
    ok({ name: 'delete_diagram_frame', args: { diagramId, id } });
    expect(inner(diagramId, a)).toMatchObject({ position: { x: 40, y: 40 } });
    expect(inner(diagramId, a).parentId).toBeUndefined();
    expect(mermaidSubgraphs(diagramId)).toEqual([]);

    const [{ id: second }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a, b] } });
    const [{ deletedIds }] = ok({ name: 'delete_diagram_frame', args: { diagramId, id: second, withContents: true } });
    expect((deletedIds as string[]).sort()).toEqual([second, a, b].sort());
    expect(doc(diagramId).nodes.map((n) => n.id)).not.toContain(a);
    expect(doc(diagramId).edges).toHaveLength(0);
  });

  it('rejects a non-Frame id', () => {
    const { diagramId, a } = diagramWithNodes();
    expect(errorOf({ name: 'update_diagram_frame', args: { diagramId, id: a, title: 'x' } })).toMatch(/not a Frame/);
  });
});

describe('#262 auto_layout_diagram', () => {
  beforeEach(freshPage);

  const positions = (diagramId: string) => Object.fromEntries(doc(diagramId).nodes.map((n) => [n.id, { ...n.position, parentId: n.parentId }]));

  it('with direction and spacing gives the same result as the manual menu + Auto, and saves the settings', () => {
    const { diagramId, a, b } = diagramWithNodes();
    ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a, b] } });
    store.temporal.getState().clear();

    ok({ name: 'auto_layout_diagram', args: { diagramId, direction: 'LR', spacing: 'spacious', scope: 'gather' } });
    const byTool = positions(diagramId);
    expect(readCanvas(store, { diagramId }).diagram).toMatchObject({ direction: 'LR', spacing: 'spacious' });
    expect(doc(diagramId).floatingLayout).toBe('gather');
    expect(pastSteps()).toBe(1);

    store.getState().undo();
    expect(doc(diagramId).diagramOrientation ?? 'TB').toBe('TB');
    const manual = store.getState();
    manual.setDiagramOrientation(diagramId, 'LR');
    manual.setDiagramLayoutSpacing(diagramId, 'spacious');
    manual.setDiagramFloatingLayout(diagramId, 'gather');
    manual.runDiagramAutoLayout(diagramId);
    expect(positions(diagramId)).toEqual(byTool);
  });

  it('keeps locked objects in place and lists them', () => {
    const { diagramId, a, c } = diagramWithNodes();
    ok({ name: 'update_diagram_node', args: { diagramId, id: c, locked: true } });
    const [{ keptInPlace }] = ok({ name: 'auto_layout_diagram', args: { diagramId, direction: 'LR' } });
    expect(keptInPlace).toEqual([{ id: c, reason: expect.stringMatching(/locked/) }]);
    expect(inner(diagramId, c).position).toEqual({ x: 400, y: 40 });
    expect(a).toBeTruthy();
  });

  it('lists objects inside a locked Frame too, with the reason, as auto_layout_page does', () => {
    const { diagramId, a } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, title: 'Box', memberIds: [a] } });
    ok({ name: 'update_diagram_frame', args: { diagramId, id, locked: true } });
    const before = { frame: inner(diagramId, id).position, a: inner(diagramId, a).position };

    const [{ keptInPlace }] = ok({ name: 'auto_layout_diagram', args: { diagramId, direction: 'LR' } });

    expect({ frame: inner(diagramId, id).position, a: inner(diagramId, a).position }).toEqual(before);

    expect(keptInPlace).toEqual(
      expect.arrayContaining([
        { id, reason: `"${id}" ("Box") is locked` },
        { id: a, reason: expect.stringMatching(new RegExp(`inside the locked Frame "${id}" \\("Box"\\)`)) },
      ])
    );
    expect(keptInPlace).toHaveLength(2);
  });
});

describe('#262 Lock and Undo', () => {
  beforeEach(freshPage);

  it('a locked Diagram rejects every Frame and Auto Layout call', () => {
    const { diagramId, a } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });
    store.getState().setNodeLocked(diagramId, true);
    for (const call of [
      { name: 'create_diagram_frame', args: { diagramId } },
      { name: 'update_diagram_frame', args: { diagramId, id, title: 'x' } },
      { name: 'delete_diagram_frame', args: { diagramId, id } },
      { name: 'move_to_diagram_frame', args: { diagramId, ids: [a] } },
      { name: 'auto_layout_diagram', args: { diagramId, direction: 'LR' } },
    ]) {
      expect(errorOf(call)).toMatch(/locked/);
    }
  });

  it('a locked Frame cannot be changed, deleted or receive members; a locked member cannot leave', () => {
    const { diagramId, a, c } = diagramWithNodes();
    const [{ id }] = ok({ name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } });
    ok({ name: 'update_diagram_frame', args: { diagramId, id, locked: true } });
    expect(errorOf({ name: 'update_diagram_frame', args: { diagramId, id, title: 'x' } })).toMatch(/is locked/);
    expect(errorOf({ name: 'delete_diagram_frame', args: { diagramId, id } })).toMatch(/is locked/);
    expect(errorOf({ name: 'move_to_diagram_frame', args: { diagramId, ids: [c], frameId: id } })).toMatch(/into the locked Frame/);
    expect(errorOf({ name: 'move_to_diagram_frame', args: { diagramId, ids: [a] } })).toMatch(/locked/);
  });

  it('a batch that builds Frames, moves members and lays out is one Undo step; a failing batch leaves nothing', () => {
    const { diagramId, a, b, c } = diagramWithNodes();
    const snapshot = doc(diagramId);
    ok(
      { name: 'create_diagram_frame', args: { diagramId, title: 'G', memberIds: [a], ref: 'f' } },
      { name: 'move_to_diagram_frame', args: { diagramId, ids: [b], frameId: 'f' } },
      { name: 'auto_layout_diagram', args: { diagramId, direction: 'LR' } }
    );
    expect(pastSteps()).toBe(1);
    store.getState().undo();
    expect(doc(diagramId)).toEqual(snapshot);

    errorOf(
      { name: 'create_diagram_frame', args: { diagramId, memberIds: [a] } },
      { name: 'move_to_diagram_frame', args: { diagramId, ids: [c], frameId: 'missing' } }
    );
    expect(doc(diagramId)).toEqual(snapshot);
    expect(pastSteps()).toBe(0);
  });
});

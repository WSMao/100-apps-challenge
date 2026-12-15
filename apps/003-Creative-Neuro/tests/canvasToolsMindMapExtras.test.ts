/**
 * #264 — Canvas Tools: MindMap Floating Nodes, Summaries and Boundaries, and reading them
 * (spec #248).
 * Public seam: `executeCanvasToolCalls` / `readCanvas` against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, readCanvas, type CanvasToolCall } from '../src/canvasTools/index.ts';
import { resolveMindMapByPath } from '../src/engine/mindmap/mindmapDocumentEngine.ts';

const store = useProjectStore;

function run(...calls: CanvasToolCall[]) {
  return executeCanvasToolCalls(store, calls);
}

function resultOf(...calls: CanvasToolCall[]): Record<string, any> {
  const batch = run(...calls);
  if (!batch.ok) throw new Error(`batch failed: ${JSON.stringify(batch.results)}`);
  const last = batch.results[batch.results.length - 1];
  if (last.status !== 'ok') throw new Error('expected ok');
  return last.result;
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

const docOf = (mindmapId: string) => resolveMindMapByPath(store.getState().nodes, [mindmapId])!.doc;
const innerNode = (mindmapId: string, id: string) => docOf(mindmapId).nodes.find((n) => n.id === id);
const pastSteps = () => store.temporal.getState().pastStates.length;

/**
 * A MindMap "Center" with topics A (A1, A2, A3) and B, built by the tools; Undo history cleared.
 */
function tripMap() {
  const { id, rootId } = resultOf({ name: 'create_mindmap', args: { text: 'Center' } });
  const { children } = resultOf({
    name: 'add_mindmap_children',
    args: {
      mindmapId: id,
      children: [{ text: 'A', children: [{ text: 'A1' }, { text: 'A2' }, { text: 'A3' }] }, { text: 'B' }],
    },
  });
  store.temporal.getState().clear();
  const [a, b] = children;
  return { id, rootId, a: a.id, a1: a.children[0].id, a2: a.children[1].id, a3: a.children[2].id, b: b.id };
}

describe('#264 add_mindmap_floating_node', () => {
  beforeEach(freshPage);

  it('adds a Floating Node with its own subtree in one Undo step, not attached to the central topic', () => {
    const map = tripMap();

    const result = resultOf({
      name: 'add_mindmap_floating_node',
      args: { mindmapId: map.id, text: 'Parking lot', children: [{ text: 'Later' }] },
    });

    const floating = innerNode(map.id, result.id)!;
    expect(floating.data).toMatchObject({ label: 'Parking lot', isFloating: true, isMindMapRoot: true });
    expect(floating.data.isMainRoot).toBeFalsy();
    expect(docOf(map.id).mainRootId).toBe(map.rootId);
    expect(docOf(map.id).edges.some((e) => e.target === result.id)).toBe(false);
    expect(result.ids).toHaveLength(1);
    expect(innerNode(map.id, result.ids[0])?.data.label).toBe('Later');
    expect(docOf(map.id).edges.some((e) => e.source === result.id && e.target === result.ids[0])).toBe(true);
    expect(pastSteps()).toBe(1);
  });

  it('places the Floating Node below the MindMap\'s content and uses the default text when none is given', () => {
    const map = tripMap();
    const bottom = Math.max(...docOf(map.id).nodes.map((n) => n.position.y + (n.height ?? 0)));

    const { id } = resultOf({ name: 'add_mindmap_floating_node', args: { mindmapId: map.id } });

    expect(innerNode(map.id, id)!.data.label).toBe('Floating Topic');
    expect(innerNode(map.id, id)!.position.y).toBeGreaterThan(bottom);
  });

  it('changes and deletes a Floating Node with the topic tools', () => {
    const map = tripMap();
    const { id, ids } = resultOf({
      name: 'add_mindmap_floating_node',
      args: { mindmapId: map.id, text: 'Old', children: [{ text: 'Child' }] },
    });

    resultOf({ name: 'update_mindmap_node', args: { mindmapId: map.id, nodeId: id, text: 'New' } });
    expect(innerNode(map.id, id)!.data.label).toBe('New');

    const { deletedIds } = resultOf({ name: 'delete_mindmap_nodes', args: { mindmapId: map.id, nodeIds: [id] } });
    expect(deletedIds.sort()).toEqual([id, ids[0]].sort());
    expect(innerNode(map.id, id)).toBeUndefined();
    expect(innerNode(map.id, map.rootId)).toBeDefined();
  });

  it('rejects adding to a locked MindMap and adds nothing', () => {
    const map = tripMap();
    store.getState().setNodeLocked(map.id, true);
    const before = docOf(map.id).nodes.length;

    expect(errorOf({ name: 'add_mindmap_floating_node', args: { mindmapId: map.id } })).toMatch(/locked/);
    expect(docOf(map.id).nodes).toHaveLength(before);
  });
});

describe('#264 add_mindmap_summary', () => {
  beforeEach(freshPage);

  it('adds a Summary over the given siblings, with its own Summary topic, in one Undo step', () => {
    const map = tripMap();

    const { id, topicId } = resultOf({
      name: 'add_mindmap_summary',
      args: { mindmapId: map.id, nodeIds: [map.a1, map.a2], text: 'Early' },
    });

    expect(docOf(map.id).summaries).toEqual([
      expect.objectContaining({ id, parentId: map.a, siblingIds: [map.a1, map.a2], summaryNodeId: topicId }),
    ]);
    expect(innerNode(map.id, topicId)!.data).toMatchObject({ label: 'Early', isSummaryNode: true });
    expect(pastSteps()).toBe(1);
  });
});

describe('#264 add_mindmap_boundary', () => {
  beforeEach(freshPage);

  it('adds a Boundary with a title around the given sibling topics in one Undo step', () => {
    const map = tripMap();

    const { id } = resultOf({
      name: 'add_mindmap_boundary',
      args: { mindmapId: map.id, nodeIds: [map.a2, map.a3], title: 'Maybe' },
    });

    expect(docOf(map.id).boundaries).toEqual([
      expect.objectContaining({ id, parentId: map.a, siblingIds: [map.a2, map.a3], title: 'Maybe' }),
    ]);
    expect(pastSteps()).toBe(1);
  });
});

describe.each([
  ['add_mindmap_summary', 'summaries'],
  ['add_mindmap_boundary', 'boundaries'],
] as const)('#264 %s rejects topics that do not fit', (tool, list) => {
  beforeEach(freshPage);

  const rejects = (map: ReturnType<typeof tripMap>, nodeIds: string[]) => {
    const error = errorOf({ name: tool, args: { mindmapId: map.id, nodeIds } });
    expect(docOf(map.id)[list]).toHaveLength(0);
    expect(pastSteps()).toBe(0);
    return error;
  };

  it('rejects topics that are not siblings instead of covering their common ancestor', () => {
    const map = tripMap();
    expect(rejects(map, [map.a1, map.b])).toMatch(/not siblings/);
  });

  it('rejects the central topic, a Floating Node and a missing topic', () => {
    const map = tripMap();
    const { id: floating } = resultOf({ name: 'add_mindmap_floating_node', args: { mindmapId: map.id } });
    store.temporal.getState().clear();

    expect(rejects(map, [map.rootId])).toMatch(/central topic or a Floating Node/);
    expect(rejects(map, [floating])).toMatch(/central topic or a Floating Node/);
    expect(rejects(map, [map.a1, 'nope'])).toMatch(/no topic "nope"/);
    expect(rejects(map, [])).toMatch(/at least one topic/);
  });

  it('rejects a locked topic and a locked MindMap', () => {
    const map = tripMap();
    resultOf({ name: 'update_mindmap_node', args: { mindmapId: map.id, nodeId: map.a2, locked: true } });
    store.temporal.getState().clear();
    expect(rejects(map, [map.a1, map.a2])).toMatch(/locked/);

    store.getState().setNodeLocked(map.id, true);
    store.temporal.getState().clear();
    expect(rejects(map, [map.a1])).toMatch(/locked MindMap/);
  });

  it('rejects a topic hidden inside a folded topic', () => {
    const map = tripMap();
    store.getState().toggleMindMapNodeCollapse([map.id], map.a);
    store.temporal.getState().clear();
    expect(rejects(map, [map.a1])).toMatch(/folded/);
  });
});

describe('#264 reading a MindMap with Floating Nodes, Summaries and Boundaries', () => {
  beforeEach(freshPage);

  it('lists Floating Nodes after the central topic, and each Summary (with its topic tree) and Boundary', () => {
    const map = tripMap();
    const [floating, summary, boundary] = run(
      { name: 'add_mindmap_floating_node', args: { mindmapId: map.id, text: 'Aside' } },
      { name: 'add_mindmap_summary', args: { mindmapId: map.id, nodeIds: [map.a1, map.a2], text: 'Early' } },
      { name: 'add_mindmap_boundary', args: { mindmapId: map.id, nodeIds: [map.a3], title: 'Late' } },
    ).results.map((r) => (r.status === 'ok' ? r.result : undefined) as Record<string, any>);
    const { ids: [detail] } = resultOf({
      name: 'add_mindmap_children',
      args: { mindmapId: map.id, parentId: summary.topicId, children: [{ text: 'Why' }] },
    });

    const read = readCanvas(store, { mindmapId: map.id }).mindmap!;

    expect(read.topics.map((t) => t.id)).toEqual([map.rootId, floating.id]);
    expect(read.topics[1]).toEqual({ id: floating.id, text: 'Aside', floating: true });
    expect(read.summaries).toEqual([
      {
        id: summary.id,
        nodeIds: [map.a1, map.a2],
        topic: { id: summary.topicId, text: 'Early', children: [{ id: detail, text: 'Why' }] },
      },
    ]);
    expect(read.boundaries).toEqual([{ id: boundary.id, nodeIds: [map.a3], title: 'Late' }]);
  });

  it('leaves the sections out when the MindMap has no Summary or Boundary', () => {
    const map = tripMap();
    const read = readCanvas(store, { mindmapId: map.id }).mindmap!;
    expect(read).not.toHaveProperty('summaries');
    expect(read).not.toHaveProperty('boundaries');
  });
});

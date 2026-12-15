/**
 * #263 — Canvas Tools: create a MindMap, add whole subtrees, siblings, change / delete topics and
 * read a MindMap's node tree (spec #248).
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

describe('#263 create_mindmap', () => {
  beforeEach(freshPage);

  it('creates a MindMap with its central topic on the current Page and returns both ids', () => {
    const { id, rootId } = resultOf({ name: 'create_mindmap', args: { x: 40, y: 60, text: 'Ideas' } });

    const state = store.getState();
    expect(state.pages[state.activePageId].nodeIds).toContain(id);
    expect(state.nodes[id]).toMatchObject({ type: 'mindmap', position: { x: 40, y: 60 }, width: 520, height: 340 });
    const doc = docOf(id);
    expect(doc.mainRootId).toBe(rootId);
    expect(doc.nodes).toHaveLength(1);
    expect(innerNode(id, rootId)?.data.label).toBe('Ideas');
  });
});

/** A MindMap built by the tools; returns its id and central topic id. */
function mindMap(text = 'Center'): { id: string; rootId: string } {
  const { id, rootId } = resultOf({ name: 'create_mindmap', args: { text } });
  store.temporal.getState().clear();
  return { id, rootId };
}

/** Labels of the children of `nodeId`, in Branch order. */
function childLabels(mindmapId: string, nodeId: string): string[] {
  const doc = docOf(mindmapId);
  return doc.edges
    .filter((e) => e.source === nodeId && (e.data?.edgeKind ?? 'branch') !== 'connector')
    .map((e) => doc.nodes.find((n) => n.id === e.target)!.data.label as string);
}

describe('#263 add_mindmap_children', () => {
  beforeEach(freshPage);

  it('adds a whole nested subtree in one call, returns every new id and is one Undo step', () => {
    const { id, rootId } = mindMap();

    const result = resultOf({
      name: 'add_mindmap_children',
      args: {
        mindmapId: id,
        parentId: rootId,
        children: [
          { text: 'A', children: [{ text: 'A1' }, { text: 'A2', children: [{ text: 'A2x' }] }] },
          { text: 'B' },
        ],
      },
    });

    expect(childLabels(id, rootId)).toEqual(['A', 'B']);
    const [a] = result.children;
    expect(innerNode(id, a.id)?.data.label).toBe('A');
    expect(childLabels(id, a.id)).toEqual(['A1', 'A2']);
    expect(childLabels(id, a.children[1].id)).toEqual(['A2x']);
    expect(result.ids).toHaveLength(5);
    expect(result.ids.map((nid: string) => innerNode(id, nid)?.data.label)).toEqual(['A', 'A1', 'A2', 'A2x', 'B']);

    expect(store.temporal.getState().pastStates).toHaveLength(1);
    store.getState().undo();
    expect(docOf(id).nodes).toHaveLength(1);
  });

  it('adds under the central topic when parentId is left out', () => {
    const { id, rootId } = mindMap();

    resultOf({ name: 'add_mindmap_children', args: { mindmapId: id, children: [{ text: 'Only' }] } });

    expect(childLabels(id, rootId)).toEqual(['Only']);
  });

  it('lays the topics out exactly like adding them by hand', () => {
    const { id, rootId } = mindMap();
    const manual = mindMap();
    const children = [{ text: 'A', children: [{ text: 'A1' }] }, { text: 'B' }];

    resultOf({ name: 'add_mindmap_children', args: { mindmapId: id, parentId: rootId, children } });
    const s = store.getState();
    const a = s.addMindMapChild([manual.id], manual.rootId, 'A')!;
    s.addMindMapChild([manual.id], a, 'A1');
    s.addMindMapChild([manual.id], manual.rootId, 'B');

    const positions = (mid: string) => docOf(mid).nodes.map((n) => [n.data.label, n.position, n.width, n.height]);
    expect(positions(id)).toEqual(positions(manual.id));
  });

  it('rejects a parent that is not in the MindMap and creates nothing', () => {
    const { id } = mindMap();

    expect(errorOf({ name: 'add_mindmap_children', args: { mindmapId: id, parentId: 'ghost', children: [{ text: 'x' }] } })).toMatch(
      /no topic "ghost" in MindMap/
    );
    expect(docOf(id).nodes).toHaveLength(1);
  });

  it('rejects an id that is not a MindMap on the current Page', () => {
    const shape = resultOf({ name: 'create_shape', args: {} }).id;
    expect(errorOf({ name: 'add_mindmap_children', args: { mindmapId: 'nope', children: [{ text: 'x' }] } })).toMatch(
      /no object with id "nope" on the current Page/
    );
    expect(errorOf({ name: 'add_mindmap_children', args: { mindmapId: shape, children: [{ text: 'x' }] } })).toMatch(/is not a MindMap/);
  });

  it('rejects adding to a locked MindMap', () => {
    const { id, rootId } = mindMap();
    store.getState().setNodeLocked(id, true);

    expect(errorOf({ name: 'add_mindmap_children', args: { mindmapId: id, parentId: rootId, children: [{ text: 'x' }] } })).toMatch(
      /is locked \(cannot change it\)/
    );
    expect(docOf(id).nodes).toHaveLength(1);
  });

  it('can use the MindMap ref from create_mindmap in the same batch', () => {
    const batch = run(
      { name: 'create_mindmap', args: { text: 'Trip', ref: 'mm' } },
      { name: 'add_mindmap_children', args: { mindmapId: 'mm', children: [{ text: 'Flights' }, { text: 'Hotel' }] } }
    );
    expect(batch.ok).toBe(true);
    const created = batch.results[0];
    if (created.status !== 'ok') throw new Error();
    const mid = created.result.id as string;
    expect(childLabels(mid, created.result.rootId as string)).toEqual(['Flights', 'Hotel']);
  });
});

describe('#263 add_mindmap_sibling', () => {
  beforeEach(freshPage);

  it('adds a topic right after the given one, under the same parent', () => {
    const { id, rootId } = mindMap();
    const { ids } = resultOf({ name: 'add_mindmap_children', args: { mindmapId: id, children: [{ text: 'A' }, { text: 'C' }] } });

    const { id: b } = resultOf({ name: 'add_mindmap_sibling', args: { mindmapId: id, nodeId: ids[0], text: 'B' } });

    expect(childLabels(id, rootId)).toEqual(['A', 'B', 'C']);
    expect(innerNode(id, b)?.data.label).toBe('B');
  });

  it('rejects a missing topic and the central topic instead of creating a Floating Node', () => {
    const { id, rootId } = mindMap();

    expect(errorOf({ name: 'add_mindmap_sibling', args: { mindmapId: id, nodeId: 'ghost' } })).toMatch(/no topic "ghost"/);
    expect(errorOf({ name: 'add_mindmap_sibling', args: { mindmapId: id, nodeId: rootId } })).toMatch(/has no parent topic/);
    expect(docOf(id).nodes).toHaveLength(1);
  });
});

describe('#263 update_mindmap_node', () => {
  beforeEach(freshPage);

  it('changes the text and Style of a topic and keeps everything else', () => {
    const { id } = mindMap();
    const [topic] = resultOf({ name: 'add_mindmap_children', args: { mindmapId: id, children: [{ text: 'Old' }] } }).ids;
    const before = innerNode(id, topic)!;

    resultOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: topic, text: 'New', style: { backgroundColor: '#fde68a' } } });

    const after = innerNode(id, topic)!;
    expect(after.data).toEqual({ ...before.data, label: 'New', backgroundColor: '#fde68a' });
  });

  it('locks a topic, after which it cannot be changed', () => {
    const { id } = mindMap();
    const [topic] = resultOf({ name: 'add_mindmap_children', args: { mindmapId: id, children: [{ text: 'Keep' }] } }).ids;

    resultOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: topic, locked: true } });

    expect(innerNode(id, topic)).toMatchObject({ locked: true, data: { locked: true } });
    expect(errorOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: topic, text: 'x' } })).toMatch(
      /"Keep"\) is locked \(cannot change it\)/
    );
  });

  it('rejects changing a topic of a locked MindMap and names the MindMap', () => {
    const { id, rootId } = mindMap();
    store.getState().setNodeLocked(id, true);

    expect(errorOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: rootId, text: 'x' } })).toMatch(
      /is inside the locked MindMap .*Ask the user to unlock the MindMap first/
    );
    expect(innerNode(id, rootId)?.data.label).toBe('Center');
  });

  it('rejects a topic that is not in the MindMap', () => {
    const { id } = mindMap();
    expect(errorOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: 'ghost', text: 'x' } })).toMatch(/no topic "ghost"/);
  });
});

describe('#263 delete_mindmap_nodes', () => {
  beforeEach(freshPage);

  it('deletes topics with everything below them and returns every deleted id', () => {
    const { id, rootId } = mindMap();
    const { children } = resultOf({
      name: 'add_mindmap_children',
      args: { mindmapId: id, children: [{ text: 'A', children: [{ text: 'A1' }] }, { text: 'B' }] },
    });

    const { deletedIds } = resultOf({ name: 'delete_mindmap_nodes', args: { mindmapId: id, nodeIds: [children[0].id] } });

    expect(deletedIds).toEqual([children[0].id, children[0].children[0].id]);
    expect(childLabels(id, rootId)).toEqual(['B']);
    expect(docOf(id).nodes).toHaveLength(2);
  });

  it('rejects the central topic, a missing topic, and a subtree holding a locked topic; nothing is deleted', () => {
    const { id, rootId } = mindMap();
    const { children } = resultOf({
      name: 'add_mindmap_children',
      args: { mindmapId: id, children: [{ text: 'A', children: [{ text: 'A1' }] }] },
    });
    resultOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: children[0].children[0].id, locked: true } });

    expect(errorOf({ name: 'delete_mindmap_nodes', args: { mindmapId: id, nodeIds: [rootId] } })).toMatch(/central topic/);
    expect(errorOf({ name: 'delete_mindmap_nodes', args: { mindmapId: id, nodeIds: ['ghost'] } })).toMatch(/no topic "ghost"/);
    expect(errorOf({ name: 'delete_mindmap_nodes', args: { mindmapId: id, nodeIds: [children[0].id] } })).toMatch(
      /"A1"\) is locked \(cannot delete it\)/
    );
    expect(docOf(id).nodes).toHaveLength(3);
  });
});

describe('#263 reading a MindMap', () => {
  beforeEach(freshPage);

  it('reads only the MindMap: its object plus the topic tree with parent / child order', () => {
    const other = resultOf({ name: 'create_shape', args: { text: 'Elsewhere' } }).id;
    const { id, rootId } = mindMap('Trip');
    const { children } = resultOf({
      name: 'add_mindmap_children',
      args: { mindmapId: id, children: [{ text: 'Flights', children: [{ text: 'Seat' }] }, { text: 'Hotel' }] },
    });
    resultOf({ name: 'update_mindmap_node', args: { mindmapId: id, nodeId: children[1].id, locked: true } });

    const summary = readCanvas(store, { mindmapId: id });

    expect(summary.objects.map((o) => o.id)).toEqual([id]);
    expect(summary.objects.map((o) => o.id)).not.toContain(other);
    expect(summary.mindmap).toEqual({
      id,
      topics: [
        {
          id: rootId,
          text: 'Trip',
          children: [
            { id: children[0].id, text: 'Flights', children: [{ id: children[0].children[0].id, text: 'Seat' }] },
            { id: children[1].id, text: 'Hotel', locked: true },
          ],
        },
      ],
    });
  });

  it('is reachable through the read_canvas tool and changes nothing', () => {
    const { id } = mindMap();
    const before = store.getState().nodes;

    const { mindmap } = resultOf({ name: 'read_canvas', args: { mindmapId: id } });

    expect(mindmap.topics).toHaveLength(1);
    expect(store.getState().nodes).toBe(before);
    expect(store.temporal.getState().pastStates).toHaveLength(0);
  });

  it('rejects an id that is not a MindMap', () => {
    expect(() => readCanvas(store, { mindmapId: 'nope' })).toThrow(/no object with id "nope" on the current Page/);
  });
});

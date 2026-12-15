/**
 * #256 — Canvas Tools: read a Page summary (spec #248).
 * Public seams: `readCanvas(store, scope)` and the `read_canvas` tool through
 * `executeCanvasToolCalls`, against the real store.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CreativeNeuroDB, setupAutoSave } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, readCanvas, type PageSummary } from '../src/canvasTools/index.ts';

const store = useProjectStore;

/** A fresh, empty Page with no Undo history. */
function emptyPage() {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
}

function shape(id: string, x: number, y: number, extra: Record<string, unknown> = {}) {
  return store.getState().addNode({
    id,
    type: 'shape',
    position: { x, y },
    width: 160,
    height: 60,
    data: { label: id, shapeType: 'rectangle' },
    ...extra,
  });
}

/**
 * Frame A (folded=false) at (1000,1000) holds nested Frame B at (+20,+40), which holds Shape `inner`
 * at (+10,+10). Shapes `s1`, `s2` are grouped, `s1` → `s2` connected with a label, `s2` is locked.
 */
function buildCanvas() {
  emptyPage();
  const s = store.getState();
  shape('s1', 10.4, 20.6, {
    data: {
      label: 'Start',
      shapeType: 'rectangle',
      backgroundColor: '#fde68a',
      borderColor: '#b45309',
      color: '#111827',
      fontSize: 18,
    },
  });
  shape('s2', 300, 20);
  s.addNode({ id: 'frameA', type: 'frame', position: { x: 1000, y: 1000 }, width: 600, height: 400, data: { label: 'Outer' } });
  s.addNode({ id: 'frameB', type: 'frame', parentId: 'frameA', position: { x: 20, y: 40 }, width: 300, height: 200, data: { label: 'Inner' } });
  shape('inner', 10, 10, { parentId: 'frameB' });
  s.addEdge({ source: 's1', target: 's2', data: { label: 'next' } });
  s.setSelectedNodes(['s1', 's2']);
  s.groupSelectedNodes();
  s.setNodeLocked('s2', true);
  s.setSelectedNodes([]);
}

function object(summary: PageSummary, id: string) {
  const found = summary.objects.find((o) => o.id === id);
  if (!found) throw new Error(`object ${id} not in summary`);
  return found;
}

describe('#256 read Page summary: whole Page', () => {
  beforeEach(buildCanvas);

  it('lists every object with type, ID, text, rounded Page position, size, Style and Lock', () => {
    const summary = readCanvas(store);
    const { pages, activePageId } = store.getState();

    expect(summary.page).toEqual({ id: activePageId, name: pages[activePageId].title });
    expect(summary.objects.map((o) => o.id).sort()).toEqual(['frameA', 'frameB', 'inner', 's1', 's2']);
    expect(object(summary, 's1')).toMatchObject({
      type: 'shape',
      shape: 'rectangle',
      text: 'Start',
      x: 10,
      y: 21,
      width: 160,
      height: 60,
      style: { backgroundColor: '#fde68a', borderColor: '#b45309', textColor: '#111827', fontSize: 18 },
    });
    expect(object(summary, 's1').locked).toBeUndefined();
    expect(object(summary, 's2').locked).toBe(true);
  });

  it('includes each Connector with both ends and its label', () => {
    const summary = readCanvas(store);
    const edgeId = store.getState().pages[store.getState().activePageId].edgeIds[0];
    expect(summary.connectors).toEqual([{ id: edgeId, sourceId: 's1', targetId: 's2', label: 'next' }]);
  });

  it('includes Logical Group members', () => {
    const summary = readCanvas(store);
    const groupId = store.getState().nodes.s1.groupId!;
    expect(summary.logicalGroups).toEqual([{ id: groupId, memberIds: ['s1', 's2'] }]);
    expect(object(summary, 's1').logicalGroupId).toBe(groupId);
    expect(object(summary, 'inner').logicalGroupId).toBeUndefined();
  });

  it('gives nested Frame parents, absolute positions and the Fold state', () => {
    store.getState().toggleFrameCollapse('frameB');
    const summary = readCanvas(store);

    expect(object(summary, 'frameA')).toMatchObject({ type: 'frame', text: 'Outer', x: 1000, y: 1000 });
    expect(object(summary, 'frameA').frameId).toBeUndefined();
    expect(object(summary, 'frameA').folded).toBeUndefined();
    expect(object(summary, 'frameB')).toMatchObject({ frameId: 'frameA', x: 1020, y: 1040, folded: true });
    expect(object(summary, 'inner')).toMatchObject({ frameId: 'frameB', x: 1030, y: 1050 });
    // A Frame is listed before what it contains.
    const order = summary.objects.map((o) => o.id);
    expect(order.indexOf('frameA')).toBeLessThan(order.indexOf('frameB'));
    expect(order.indexOf('frameB')).toBeLessThan(order.indexOf('inner'));
  });

  it('marks the selected objects and Connectors', () => {
    const edgeId = store.getState().pages[store.getState().activePageId].edgeIds[0];
    store.getState().setSelectedNodes(['inner']);
    store.getState().setSelectedEdges([edgeId]);
    const summary = readCanvas(store);

    expect(object(summary, 'inner').selected).toBe(true);
    expect(object(summary, 's1').selected).toBeUndefined();
    expect(summary.connectors[0].selected).toBe(true);
  });

  it('shows a Diagram and a MindMap as one object each', () => {
    const s = store.getState();
    const diagramId = s.addNode({ type: 'diagram', position: { x: 0, y: 600 }, width: 400, height: 300 });
    const mindmapId = s.addNode({ type: 'mindmap', position: { x: 500, y: 600 }, width: 400, height: 300 });
    const summary = readCanvas(store);

    expect(object(summary, diagramId)).toMatchObject({ type: 'diagram', x: 0, y: 600, width: 400, height: 300 });
    expect(object(summary, mindmapId)).toMatchObject({ type: 'mindmap', x: 500, y: 600, width: 400, height: 300 });
    const json = JSON.stringify(summary);
    expect(json).not.toContain('"nodes"');
    expect(json).not.toContain('mermaid');
  });

  it('is identical when the same canvas is read twice', () => {
    const first = JSON.stringify(readCanvas(store));
    const second = JSON.stringify(readCanvas(store));
    expect(second).toBe(first);
  });
});

describe('#256 read Page summary: partial reads', () => {
  beforeEach(buildCanvas);

  it('reads only the given objects, with the Connectors attached to them', () => {
    const summary = readCanvas(store, { ids: ['s2', 'inner'] });
    expect(summary.objects.map((o) => o.id)).toEqual(['s2', 'inner']);
    expect(summary.connectors.map((c) => [c.sourceId, c.targetId])).toEqual([['s1', 's2']]);
    expect(summary.logicalGroups.map((g) => g.memberIds)).toEqual([['s1', 's2']]);
  });

  it('reads only the selected objects', () => {
    store.getState().setSelectedNodes(['frameB']);
    const summary = readCanvas(store, { selectedOnly: true });
    expect(summary.objects.map((o) => o.id)).toEqual(['frameB']);
    expect(summary.connectors).toEqual([]);
    expect(summary.logicalGroups).toEqual([]);
  });

  it('rejects an ID that is not on the current Page', () => {
    expect(() => readCanvas(store, { ids: ['nope'] })).toThrow(/nope/);
  });
});

describe('#256 read Page summary: the read_canvas tool', () => {
  beforeEach(buildCanvas);

  it('returns the same summary as readCanvas and can read an object created earlier in the batch', () => {
    const batch = executeCanvasToolCalls(store, [
      { name: 'create_shape', args: { text: 'New', ref: 'n' } },
      { name: 'read_canvas', args: { ids: ['n'] } },
    ]);
    expect(batch.ok).toBe(true);
    const read = batch.results[1];
    if (read.status !== 'ok') throw new Error(JSON.stringify(read));
    const summary = read.result as unknown as PageSummary;
    expect(summary.objects).toHaveLength(1);
    expect(summary.objects[0]).toMatchObject({ type: 'shape', text: 'New' });
    expect(summary).toEqual(readCanvas(store, { ids: [summary.objects[0].id] }));
  });

  it('reports an unknown ID as an error', () => {
    const batch = executeCanvasToolCalls(store, [{ name: 'read_canvas', args: { ids: ['nope'] } }]);
    expect(batch.ok).toBe(false);
    expect(batch.results[0]).toMatchObject({ status: 'error', error: expect.stringContaining('nope') });
  });
});

describe('#256 read Page summary: no Undo step and no auto-save', () => {
  const DEBOUNCE_MS = 500;
  let database: CreativeNeuroDB;
  let stop: () => void;
  let puts: number;

  beforeEach(() => {
    vi.useFakeTimers();
    buildCanvas();
    store.getState().undo(); // leave something to Redo, to see the Redo stack survives a read
    database = new CreativeNeuroDB();
    puts = 0;
    const put = database.projects.put.bind(database.projects);
    database.projects.put = ((item: Parameters<typeof put>[0]) => {
      puts += 1;
      return put(item);
    }) as typeof database.projects.put;
    stop = setupAutoSave(store, database, DEBOUNCE_MS);
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('reading through readCanvas or the tool leaves Undo/Redo history and the saved project alone', async () => {
    const { pastStates, futureStates } = store.temporal.getState();
    const before = store.getState();

    readCanvas(store);
    readCanvas(store, { selectedOnly: true });
    executeCanvasToolCalls(store, [{ name: 'read_canvas', args: {} }]);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    expect(store.temporal.getState().pastStates).toHaveLength(pastStates.length);
    expect(store.temporal.getState().futureStates).toHaveLength(futureStates.length);
    expect(store.getState().nodes).toBe(before.nodes);
    expect(store.getState().pages).toBe(before.pages);
    expect(puts).toBe(0);
  });
});

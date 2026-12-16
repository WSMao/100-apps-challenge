/**
 * #310 - the editable conversion preview (spec #253): a temporary Diagram / MindMap node in the real store.
 * Public seams: `openTemporaryPreview` (imageToGraphic), the store, autosave / repository / export / duplicate,
 * `normalizeProjectRecord`, and the `read_canvas` tool. Real store, in-memory database.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, repositoryFor, setupAutoSave, flushAutoSave } from '../src/db/index.ts';
import { buildUnifiedProjectPayload } from '../src/utils/exportUtils.ts';
import { normalizeProjectRecord } from '../src/types/projectRecord.ts';
import { duplicateProject } from '../src/workspace/duplicateProject.ts';
import { executeCanvasToolCalls } from '../src/canvasTools/index.ts';
import { openTemporaryPreview, recognitionToDiagram, recognitionToMindMap, type ConversionResult } from '../src/imageToGraphic/index.ts';
import { isTemporaryNodeId } from '../src/utils/temporaryNodes.ts';
import type { ImageRecognition } from '../src/ai/recognition/index.ts';
import type { DiagramDocument, MindMapDocument } from '../src/types/index.ts';

const store = useProjectStore;
const rec = (over: Partial<ImageRecognition>): ImageRecognition => ({ kind: 'diagram', direction: 'TB', nodes: [], edges: [], groups: [], ...over });
const diagramResult = (): ConversionResult => ({
  kind: 'diagram',
  ...recognitionToDiagram(rec({ nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }, { id: 'b', text: 'B', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }] }), { idPrefix: 't' }),
});
const mindMapResult = (): ConversionResult => ({
  kind: 'mindmap',
  ...recognitionToMindMap(rec({ kind: 'mindmap', nodes: [{ id: 'r', text: 'Root', shape: 'other' }, { id: 'c', text: 'Child', shape: 'other', parentId: 'r', order: 0 }] }), { idPrefix: 't' }),
});

function addImage(): string {
  const id = store.getState().addNode({ type: 'image', position: { x: 200, y: 100 }, width: 300, height: 200, data: { assetId: 'asset-1', naturalWidth: 600, naturalHeight: 400 } } as never);
  store.temporal.getState().clear();
  return id;
}
const temporaryIds = () => Object.keys(store.getState().nodes).filter(isTemporaryNodeId);
const labels = (doc: DiagramDocument | MindMapDocument) => doc.nodes.map((n) => n.data.label).sort();

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Convert');
  store.temporal.getState().clear();
  store.temporal.getState().resume();
});

describe('#310 the temporary node', () => {
  it('lives in the store on no Page, and Undo recording is paused while it is open', () => {
    const preview = openTemporaryPreview(store, diagramResult());
    const state = store.getState();
    expect(state.nodes[preview.id].type).toBe('diagram');
    expect(Object.values(state.pages).some((p) => p.nodeIds.includes(preview.id))).toBe(false);
    expect(store.temporal.getState().isTracking).toBe(false);

    // an edit made in the preview does not enter the Undo history
    state.updateNodeData(preview.id, { title: 'Edited' });
    expect(store.temporal.getState().pastStates).toHaveLength(0);
    preview.discard();
  });

  it('Cancel (discard) deletes it, resumes recording and leaves the canvas as before', () => {
    const id = addImage();
    const before = store.getState().pages;
    const preview = openTemporaryPreview(store, mindMapResult());
    preview.discard();
    expect(temporaryIds()).toEqual([]);
    expect(store.temporal.getState().isTracking).toBe(true);
    expect(store.getState().pages).toBe(before);
    expect(store.getState().nodes[id]).toBeDefined();
    expect(store.temporal.getState().pastStates).toHaveLength(0);
    preview.discard(); // twice is fine
    expect(store.temporal.getState().isTracking).toBe(true);
  });

  it('does not resume recording that was already paused', () => {
    store.temporal.getState().pause();
    const preview = openTemporaryPreview(store, diagramResult());
    preview.discard();
    expect(store.temporal.getState().isTracking).toBe(false);
  });
});

describe('#310 Confirm: one Undo step', () => {
  it.each([['diagram', diagramResult], ['mindmap', mindMapResult]] as const)('the edited %s replaces the Image, centered on it, and one Undo brings the Image back', (_kind, make) => {
    const id = addImage();
    const preview = openTemporaryPreview(store, make());
    // edit the temporary node as the focus editors do (through store actions)
    store.getState().updateNodeData(preview.id, { title: 'My title' });
    const node = store.getState().nodes[preview.id];
    const edited = JSON.parse(JSON.stringify(preview.kind === 'diagram' ? node.data.diagram : node.data.mindmap));
    edited.nodes[0].data.label = 'EDITED';
    store.setState((s) => {
      if (preview.kind === 'diagram') s.nodes[preview.id].data.diagram = edited;
      else s.nodes[preview.id].data.mindmap = edited;
    });

    const outcome = preview.confirm(id);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const state = store.getState();
    expect(temporaryIds()).toEqual([]);
    expect(state.nodes[id]).toBeUndefined();
    const placed = state.nodes[outcome.diagramId];
    expect(labels((placed.data.diagram ?? placed.data.mindmap) as DiagramDocument)).toContain('EDITED');
    expect(placed.position.x + (placed.width ?? 0) / 2).toBeCloseTo(350, 5);
    expect(placed.position.y + (placed.height ?? 0) / 2).toBeCloseTo(200, 5);
    expect(store.temporal.getState().isTracking).toBe(true);
    expect(placed.data.title).toBe('My title');
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.temporal.getState().undo();
    expect(store.getState().nodes[id]).toBeDefined();
    expect(store.getState().nodes[outcome.diagramId]).toBeUndefined();
    expect(temporaryIds()).toEqual([]);
    store.temporal.getState().redo();
    expect(store.getState().nodes[outcome.diagramId]).toBeDefined();
  });

  it('the edited title and label survive Undo then Redo (they are part of the one step)', () => {
    const id = addImage();
    const preview = openTemporaryPreview(store, diagramResult());
    store.getState().updateNodeData(preview.id, { title: 'Kept title', label: 'Kept label' });
    const outcome = preview.confirm(id);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.temporal.getState().undo();
    store.temporal.getState().redo();

    const placed = store.getState().nodes[outcome.diagramId];
    expect(placed.data.title).toBe('Kept title');
    expect(placed.data.label).toBe('Kept label');
  });

  it('the placed node never exists without the edited title (it is written in the same step as the placement)', () => {
    const id = addImage();
    const preview = openTemporaryPreview(store, diagramResult());
    store.getState().updateNodeData(preview.id, { title: 'Same step' });
    const before = new Set(Object.keys(store.getState().nodes));
    const seen: Array<string | undefined> = [];
    const stop = store.subscribe((state) => {
      for (const node of Object.values(state.nodes)) if (node.type === 'diagram' && !before.has(node.id)) seen.push(node.data.title);
    });
    preview.confirm(id);
    stop();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((title) => title === 'Same step')).toBe(true);
  });

  it('a locked Image refuses; the preview and its edits stay, nothing else changes', () => {
    const id = addImage();
    store.getState().updateNodeData(id, { locked: true } as never);
    store.setState((s) => {
      s.nodes[id].locked = true;
    });
    store.temporal.getState().clear();
    const preview = openTemporaryPreview(store, diagramResult());
    store.getState().updateNodeData(preview.id, { title: 'Keep me' });

    const outcome = preview.confirm(id);

    expect(outcome.ok).toBe(false);
    expect(outcome.ok === false && outcome.locked).toBe(true);
    expect(store.getState().nodes[id]).toBeDefined();
    expect(temporaryIds()).toHaveLength(1);
    expect(store.getState().nodes[temporaryIds()[0]].data.title).toBe('Keep me');
    expect(store.temporal.getState().isTracking).toBe(false);
    preview.discard();
    expect(store.temporal.getState().pastStates).toHaveLength(0);
  });
});

describe('#310 everything that persists or shares skips it', () => {
  let database: CreativeNeuroDB;
  beforeEach(() => {
    database = new CreativeNeuroDB();
  });

  it('saving (repository, as autosave does) leaves it out; the open project keeps it', async () => {
    const preview = openTemporaryPreview(store, diagramResult());
    const state = store.getState();
    const record = { ...state.project, activePageId: state.activePageId, boards: state.boards, pages: state.pages, nodes: state.nodes, edges: state.edges, location: state.projectLocation };
    await repositoryFor(database).save(record as never);
    const loaded = await repositoryFor(database).load(state.project.id);
    expect(Object.keys(loaded!.nodes).some(isTemporaryNodeId)).toBe(false);
    expect(Object.keys(loaded!.nodes).length).toBe(Object.keys(state.nodes).length - 1);
    expect(store.getState().nodes[preview.id]).toBeDefined();
    preview.discard();
  });

  it('autosave never writes it, whether the edit touched it or not', async () => {
    vi.useFakeTimers();
    try {
      const stop = setupAutoSave(store, database, 100);
      const preview = openTemporaryPreview(store, diagramResult());
      store.getState().updateNodeData(preview.id, { title: 'x' });
      let puts = 0;
      const put = database.projects.put.bind(database.projects);
      database.projects.put = ((item: Parameters<typeof put>[0]) => {
        puts += 1;
        expect(Object.keys((item as { nodes: object }).nodes).some(isTemporaryNodeId)).toBe(false);
        return put(item);
      }) as typeof database.projects.put;
      await vi.advanceTimersByTimeAsync(300);

      store.getState().updateNodeData(store.getState().activePageId && Object.keys(store.getState().nodes).find((k) => !isTemporaryNodeId(k))!, { label: 'real edit' });
      await flushAutoSave(store, database);
      expect(puts).toBeGreaterThan(0);
      const saved = await repositoryFor(database).load(store.getState().project.id);
      expect(Object.keys(saved!.nodes).some(isTemporaryNodeId)).toBe(false);
      preview.discard();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('export (.neuro.json payload) leaves it out', () => {
    const preview = openTemporaryPreview(store, mindMapResult());
    const payload = buildUnifiedProjectPayload(store.getState());
    expect(Object.keys(payload.nodes).some(isTemporaryNodeId)).toBe(false);
    expect(Object.keys(payload.nodes).length).toBe(Object.keys(store.getState().nodes).length - 1);
    preview.discard();
  });

  it('duplicate project copies the saved project, which never held it', async () => {
    const preview = openTemporaryPreview(store, diagramResult());
    const state = store.getState();
    await repositoryFor(database).save({ ...state.project, activePageId: state.activePageId, boards: state.boards, pages: state.pages, nodes: state.nodes, edges: state.edges, location: state.projectLocation } as never);
    const copyId = await duplicateProject(database, state.project.id, store);
    const copy = await repositoryFor(database).load(copyId!);
    expect(Object.keys(copy!.nodes).some(isTemporaryNodeId)).toBe(false);
    preview.discard();
  });

  it('a leftover in a stored record is dropped on the next load', () => {
    const preview = openTemporaryPreview(store, diagramResult());
    const state = store.getState();
    const leftover = { ...state.project, boards: state.boards, pages: state.pages, nodes: state.nodes, edges: state.edges };
    const normalized = normalizeProjectRecord(leftover as never);
    expect(Object.keys(normalized.nodes).some(isTemporaryNodeId)).toBe(false);
    preview.discard();
    store.getState().setProject(leftover as never); // opening the project loads through the same path
    expect(temporaryIds()).toEqual([]);
  });

  it('read_canvas does not report it', () => {
    const preview = openTemporaryPreview(store, diagramResult());
    const batch = executeCanvasToolCalls(store, [{ name: 'read_canvas', args: {} }]);
    expect(JSON.stringify(batch.results)).not.toContain(preview.id);
    preview.discard();
  });

  it('read_canvas ignores it even when asked for it by id or as a Diagram / MindMap scope', () => {
    const diagramPreview = openTemporaryPreview(store, diagramResult());
    const mindMapPreview = openTemporaryPreview(store, mindMapResult());
    for (const args of [{}, { selectedOnly: true }, { ids: [diagramPreview.id] }, { diagramId: diagramPreview.id }, { mindmapId: mindMapPreview.id }]) {
      const batch = executeCanvasToolCalls(store, [{ name: 'read_canvas', args }]);
      const text = JSON.stringify(batch.results);
      expect(text).not.toContain('"id":"' + diagramPreview.id);
      expect(text).not.toContain('"id":"' + mindMapPreview.id);
      expect(text).not.toContain('"hostId":"' + diagramPreview.id);
    }
    diagramPreview.discard();
    mindMapPreview.discard();
  });

  it('duplicate project through the open project (autosave flush) copies no temporary node', async () => {
    const database = new CreativeNeuroDB();
    const stop = setupAutoSave(store, database, 100);
    const preview = openTemporaryPreview(store, diagramResult());
    store.getState().updateNodeData(preview.id, { title: 'temp' });
    store.getState().addPage('Other'); // a real edit, so the flush has something to write
    const copyId = await duplicateProject(database, store.getState().project.id, store);
    const copy = await repositoryFor(database).load(copyId!);
    expect(copy).toBeTruthy();
    expect(Object.keys(copy!.nodes).some(isTemporaryNodeId)).toBe(false);
    expect(JSON.stringify(copy)).not.toContain(preview.id);
    preview.discard();
    stop();
  });
});

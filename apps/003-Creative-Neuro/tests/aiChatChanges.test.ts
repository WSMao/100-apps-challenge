/**
 * #269 — AI chat (spec #249): what a response changed, and Lock refusals.
 * Public seams: `runChatResponse` (scripted fake model, real canvas tools, real store) →
 * `responseChanges(batches)` / `lockRefusals(batches)`; `revealChangedObject(store, object)`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls } from '../src/canvasTools/index.ts';
import {
  runChatResponse,
  responseChanges,
  lockRefusals,
  type ChatEvent,
  type ChatModel,
  type ChatModelReply,
  type ChatModelRequest,
} from '../src/ai/chat/index.ts';
import { revealChangedObject } from '../src/components/aiChat/revealChangedObject.ts';

const store = useProjectStore;
type ToolBatch = Extract<ChatEvent, { type: 'toolBatch' }>;

function scriptedModel(...replies: Array<ChatModelReply | ((request: ChatModelRequest) => ChatModelReply)>): ChatModel {
  let calls = 0;
  return {
    async generate(request) {
      const next = replies[calls++];
      if (!next) return { text: 'out of script', toolCalls: [] };
      return typeof next === 'function' ? next(request) : next;
    },
  };
}

/** The ids the last batch's calls returned, in call order. */
function returnedIds(request: ChatModelRequest): string[] {
  const results = request.conversation.filter((e) => e.role === 'tool').at(-1);
  if (results?.role !== 'tool') throw new Error('no tool results yet');
  return results.results.map((r) => (r.response as { result?: { id?: string } }).result?.id ?? '');
}

async function run(model: ChatModel) {
  const batches: ToolBatch[] = [];
  const result = await runChatResponse({
    store,
    model,
    userText: 'go',
    onEvent: (e) => e.type === 'toolBatch' && batches.push(e),
  });
  return { result, batches };
}

/** Objects already on the canvas before the response (made by the user, not the AI). */
function existingShapes(...texts: string[]): string[] {
  const batch = executeCanvasToolCalls(
    store,
    texts.map((text, i) => ({ name: 'create_shape', args: { text, x: i * 300, y: 400 } })),
  );
  return batch.results.map((r) => (r.status === 'ok' ? (r.result.id as string) : ''));
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

describe('#269 change list', () => {
  it('lists what one response created, modified and deleted, across several batches', async () => {
    const [kept, removed] = existingShapes('Kept', 'Removed');
    let a = '';
    let b = '';
    const model = scriptedModel(
      {
        toolCalls: [
          { name: 'create_shape', args: { text: 'A', x: 0, y: 0 } },
          { name: 'create_shape', args: { text: 'B', x: 300, y: 0 } },
        ],
      },
      (request) => {
        [a, b] = returnedIds(request);
        return {
          toolCalls: [
            { name: 'update_object', args: { id: a, text: 'A renamed' } },
            { name: 'update_object', args: { id: kept, text: 'Kept, changed' } },
          ],
        };
      },
      () => ({ toolCalls: [{ name: 'delete_objects', args: { ids: [b, removed] } }] }),
      { text: 'Done.', toolCalls: [] },
    );

    const { result, batches } = await run(model);

    expect(result.end).toEqual({ kind: 'done' });
    const changes = responseChanges(batches);
    // Created then changed counts as created (with its latest text); created then deleted is not listed.
    expect(changes.created).toEqual([{ id: a, kind: 'object', type: 'shape', name: 'A renamed' }]);
    expect(changes.modified).toEqual([{ id: kept, kind: 'object', type: 'shape', name: 'Kept, changed' }]);
    expect(changes.deleted).toEqual([{ id: removed, kind: 'object', type: 'shape', name: 'Removed' }]);
  });
});

describe('#269 Lock refusals', () => {
  it('names the locked objects the AI could not change, and that batch leaves the canvas as it was', async () => {
    const [locked, inFrame, free] = existingShapes('Locked one', 'In the Frame', 'Free');
    const frame = executeCanvasToolCalls(store, [
      { name: 'create_frame', args: { title: 'Box', x: 0, y: 800 } },
    ]).results[0];
    const frameId = frame.status === 'ok' ? (frame.result.id as string) : '';
    executeCanvasToolCalls(store, [{ name: 'move_to_frame', args: { ids: [inFrame], frameId } }]);
    store.getState().setNodeLocked(locked, true);
    store.getState().setNodeLocked(frameId, true);
    const before = store.getState().nodes;

    const model = scriptedModel(
      {
        toolCalls: [
          { name: 'update_object', args: { id: free, text: 'Free, changed' } },
          { name: 'update_object', args: { id: locked, text: 'nope' } },
        ],
      },
      { toolCalls: [{ name: 'delete_objects', args: { ids: [inFrame] } }] },
      { text: 'Some objects are locked.', toolCalls: [] },
    );

    const { batches } = await run(model);

    expect(batches.map((b) => b.result.ok)).toEqual([false, false]);
    expect(lockRefusals(batches)).toEqual([
      { id: locked, kind: 'object', type: 'shape', name: 'Locked one' },
      { id: frameId, kind: 'object', type: 'frame', name: 'Box' },
    ]);
    // Rolled back: nothing changed, not even the unlocked object of the same batch.
    expect(store.getState().nodes).toEqual(before);
    expect(responseChanges(batches)).toEqual({ created: [], modified: [], deleted: [] });
  });
});

describe('#269 clicking an object in the change list', () => {
  it('selects it and brings it into view, switching back to its Page if needed', () => {
    const [shape, other] = existingShapes('Here', 'There');
    const pageId = store.getState().activePageId;
    const otherPage = store.getState().addPage('Elsewhere');
    store.getState().setActivePage(otherPage);
    const shownIds: string[] = [];

    const revealed = revealChangedObject(store, { id: shape, kind: 'object', type: 'shape' }, (id) => shownIds.push(id));

    expect(revealed).toBe(true);
    expect(store.getState().activePageId).toBe(pageId);
    expect(store.getState().selectedNodeIds).toEqual([shape]);
    expect(shownIds).toEqual([shape]);
    expect(store.getState().selectedNodeIds).not.toContain(other);
  });

  it('selects a Connector and brings its start into view', () => {
    const [a, b] = existingShapes('A', 'B');
    const made = executeCanvasToolCalls(store, [{ name: 'create_connector', args: { sourceId: a, targetId: b } }]).results[0];
    const connector = made.status === 'ok' ? (made.result.id as string) : '';
    const shownIds: string[] = [];

    expect(revealChangedObject(store, { id: connector, kind: 'connector' }, (id) => shownIds.push(id))).toBe(true);

    expect(store.getState().selectedEdgeIds).toEqual([connector]);
    expect(store.getState().selectedNodeIds).toEqual([]);
    expect(shownIds).toEqual([a]);
  });

  it('does nothing for an object that no longer exists', () => {
    const shownIds: string[] = [];
    const selected = store.getState().selectedNodeIds;

    expect(revealChangedObject(store, { id: 'gone', kind: 'object', type: 'shape' }, (id) => shownIds.push(id))).toBe(false);

    expect(store.getState().selectedNodeIds).toBe(selected);
    expect(shownIds).toEqual([]);
  });
});

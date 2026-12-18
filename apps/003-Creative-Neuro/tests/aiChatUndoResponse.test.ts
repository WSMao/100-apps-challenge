/**
 * #270 — AI chat (spec #249): "Undo this response" undoes every tool batch of one AI response at
 * once, only while those batches are still the newest history.
 * Public seam: `createChatSession` (`undoResponse`, `responseUndoState`) with a fake model, the real
 * canvas tools and the real store.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  type AssistantChatMessage,
  type ChatModel,
  type ChatModelReply,
  type ChatSession,
} from '../src/ai/chat/index.ts';

const store = useProjectStore;

function scripted(...replies: ChatModelReply[]): ChatModel {
  let calls = 0;
  return { generate: async () => replies[calls++] ?? { text: 'out of script', toolCalls: [] } };
}

const shape = (text: string) => ({ name: 'create_shape', args: { shape: 'rectangle', text } });

/** A response that runs two batches (three objects), then answers. */
const twoBatches = () =>
  scripted(
    { toolCalls: [shape('A'), shape('B')] },
    { toolCalls: [shape('C')] },
    { text: 'Added A, B and C.', toolCalls: [] },
  );

const scene = () => {
  const { project, boards, pages, nodes, edges, activePageId } = store.getState();
  return JSON.parse(JSON.stringify({ project, boards, pages, nodes, edges, activePageId }));
};
const labels = () => {
  const s = store.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]?.data?.label).filter((l) => ['A', 'B', 'C', 'D'].includes(l));
};
const answer = (session: ChatSession, index = 0) =>
  session.state.get().messages.filter((m): m is AssistantChatMessage => m.role === 'assistant')[index];

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

afterEach(disposeTestChatSessions);

describe('#270 undo this response', () => {
  it('restores the canvas to exactly its state before the response, across several batches', async () => {
    const session = createTestChatSession({ store, getModel: twoBatches });
    const before = scene();

    await session.send('add A, B and C');
    expect(labels()).toEqual(['A', 'B', 'C']);
    expect(session.responseUndoState(answer(session).id)).toBe('available');

    expect(session.undoResponse(answer(session).id)).toBe(true);

    expect(scene()).toEqual(before);
    expect(session.responseUndoState(answer(session).id)).toBe('undone');
  });

  it('is disabled after a later change by the user, and then does nothing', async () => {
    const session = createTestChatSession({ store, getModel: twoBatches });
    await session.send('add A, B and C');
    store.getState().updateNodeData(store.getState().pages[store.getState().activePageId].nodeIds[0], { label: 'user edit' });
    const afterUserEdit = scene();

    expect(session.responseUndoState(answer(session).id)).toBe('superseded');
    expect(session.undoResponse(answer(session).id)).toBe(false);
    expect(scene()).toEqual(afterUserEdit);
  });

  it('is disabled after a later response changed the canvas; the later one can still be undone', async () => {
    let turn = 0;
    const session = createTestChatSession({
      store,
      getModel: () =>
        turn++ === 0
          ? twoBatches()
          : scripted({ toolCalls: [shape('D')] }, { text: 'Added D.', toolCalls: [] }),
    });
    await session.send('add A, B and C');
    await session.send('add D');

    expect(session.responseUndoState(answer(session, 0).id)).toBe('superseded');
    expect(session.responseUndoState(answer(session, 1).id)).toBe('available');
    expect(session.undoResponse(answer(session, 1).id)).toBe(true);
    expect(labels()).toEqual(['A', 'B', 'C']);
    // The earlier response's batches are the newest history again.
    expect(session.responseUndoState(answer(session, 0).id)).toBe('available');
  });

  it('is disabled after ⌘Z undid one of its batches; ⌘Z / ⌘⇧Z still work per batch', async () => {
    const session = createTestChatSession({ store, getModel: twoBatches });
    await session.send('add A, B and C');

    store.getState().undo();
    expect(labels()).toEqual(['A', 'B']);
    expect(session.responseUndoState(answer(session).id)).toBe('superseded');
    store.getState().redo();
    expect(labels()).toEqual(['A', 'B', 'C']);
  });

  it('has nothing to undo when the response changed nothing', async () => {
    const session = createTestChatSession({ store, getModel: () => scripted({ text: 'Hello.', toolCalls: [] }) });
    await session.send('hi');

    expect(session.responseUndoState(answer(session).id)).toBe('none');
    expect(session.undoResponse(answer(session).id)).toBe(false);
  });

  it('does not count a failed (rolled back) batch', async () => {
    const session = createTestChatSession({
      store,
      getModel: () =>
        scripted(
          { toolCalls: [shape('A')] },
          { toolCalls: [shape('B'), { name: 'delete_objects', args: { ids: ['missing'] } }] },
          { text: 'Added A.', toolCalls: [] },
        ),
    });
    const before = scene();
    await session.send('add A and B');

    expect(answer(session).batches.map((b) => b.result.ok)).toEqual([true, false]);
    expect(session.undoResponse(answer(session).id)).toBe(true);
    expect(scene()).toEqual(before);
  });

  it('waits while a response runs', async () => {
    let release!: (reply: ChatModelReply) => void;
    let calls = 0;
    const session = createTestChatSession({
      store,
      getModel: () => ({
        generate: async () =>
          calls++ === 0 ? { toolCalls: [shape('A')] } : new Promise<ChatModelReply>((resolve) => (release = resolve)),
      }),
    });
    const sending = session.send('add A');
    await vi.waitFor(() => expect(answer(session).batches).toHaveLength(1)); // the batch ran; the next model call is pending

    expect(session.responseUndoState(answer(session).id)).toBe('running');
    expect(session.undoResponse(answer(session).id)).toBe(false);
    release({ text: 'Added A.', toolCalls: [] });
    await sending;
    expect(session.responseUndoState(answer(session).id)).toBe('available');
  });

  it('is gone after another project is opened (history cleared)', async () => {
    const session = createTestChatSession({ store, getModel: twoBatches });
    await session.send('add A, B and C');
    store.temporal.getState().clear();

    expect(session.responseUndoState(answer(session).id)).toBe('superseded');
  });
});

/**
 * #268 — AI chat (spec #249): status, stop and failures in the middle of a response.
 * - status tells "thinking" (model call) from "editing" (canvas tools running);
 * - stop: no further model calls or tool batches; batches already applied stay;
 * - a model / network failure mid-response ends it as an error and leaves the canvas as the last
 *   applied batch left it.
 * Public seam: `createChatSession` with a fake model (the only mock: the external AI), the real
 * canvas tools and the real store.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { type ChatModel, type ChatModelReply, type ChatSession } from '../src/ai/chat/index.ts';

const store = useProjectStore;

function nodesWithLabel(label: string) {
  const s = store.getState();
  return s.pages[s.activePageId].nodeIds.filter((id) => s.nodes[id]?.data.label === label);
}

const createShape = (text: string): ChatModelReply => ({ toolCalls: [{ name: 'create_shape', args: { text } }] });

function lastAnswer(session: ChatSession) {
  const answer = session.state.get().messages.at(-1);
  if (answer?.role !== 'assistant') throw new Error('no AI message');
  return answer;
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

afterEach(disposeTestChatSessions);

describe('#268 status, stop and errors', () => {
  it('status goes thinking → editing (while the tools run) → thinking → idle', async () => {
    const seen: Array<string | null> = [];
    let calls = 0;
    const model: ChatModel = {
      async generate() {
        return ++calls === 1 ? createShape('one') : { text: 'done', toolCalls: [] };
      },
    };
    const session = createTestChatSession({ store, getModel: () => model });
    session.state.subscribe(() => {
      const { status } = session.state.get();
      if (seen.at(-1) !== status) seen.push(status);
    });

    await session.send('add one');

    expect(seen).toEqual(['thinking', 'editing', 'thinking', null]);
  });

  it('"editing" is the status at a task boundary before the batch runs, so the panel can paint it', async () => {
    let calls = 0;
    const model: ChatModel = {
      async generate() {
        return ++calls === 1 ? createShape('painted') : { text: 'done', toolCalls: [] };
      },
    };
    const session = createTestChatSession({ store, getModel: () => model });

    const sending = session.send('add one');
    // What the browser could render: the state between tasks, not within one.
    const atTaskBoundaries: Array<{ status: string | null; applied: boolean }> = [];
    for (let i = 0; i < 20 && session.state.get().running; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      atTaskBoundaries.push({ status: session.state.get().status, applied: nodesWithLabel('painted').length > 0 });
    }
    await sending;

    expect(atTaskBoundaries).toContainEqual({ status: 'editing', applied: false });
    expect(nodesWithLabel('painted')).toHaveLength(1);
  });

  it('stop after a batch: the batch stays, and no further model call or batch runs', async () => {
    let calls = 0;
    let session!: ChatSession;
    const model: ChatModel = {
      async generate() {
        calls++;
        if (calls === 1) return createShape('kept');
        session.stop(); // the user presses Stop while the second call is in flight…
        return createShape('never'); // …and the reply arrives anyway
      },
    };
    session = createTestChatSession({ store, getModel: () => model });

    await session.send('add two');

    expect(calls).toBe(2);
    expect(nodesWithLabel('kept')).toHaveLength(1);
    expect(nodesWithLabel('never')).toEqual([]);
    expect(lastAnswer(session).end).toEqual({ kind: 'stopped' });
    expect(lastAnswer(session).batches).toHaveLength(1);
    expect(session.state.get()).toMatchObject({ running: false, status: null });
  });

  it('a quota error mid-response: the earlier batch stays, the failed step changes nothing, the error is kept', async () => {
    let calls = 0;
    const quota = new AiProxyError('quota-exceeded', 'Gemini quota used up', 429);
    const model: ChatModel = {
      async generate() {
        if (++calls === 1) return createShape('first');
        throw quota;
      },
    };
    const session = createTestChatSession({ store, getModel: () => model });
    await session.send('add one');
    const after = structuredClone({ nodes: store.getState().nodes, edges: store.getState().edges });

    expect(nodesWithLabel('first')).toHaveLength(1);
    expect(lastAnswer(session).end).toEqual({ kind: 'error', error: quota });
    expect(store.temporal.getState().pastStates).toHaveLength(1);
    expect({ nodes: store.getState().nodes, edges: store.getState().edges }).toEqual(after);
  });

  it('a network failure on the first call leaves the canvas exactly as it was', async () => {
    const before = structuredClone({ nodes: store.getState().nodes, edges: store.getState().edges });
    const model: ChatModel = {
      async generate() {
        throw new AiProxyError('proxy-unreachable', 'Could not reach the AI proxy');
      },
    };
    const session = createTestChatSession({ store, getModel: () => model });

    await session.send('add one');

    expect(lastAnswer(session).end).toMatchObject({ kind: 'error' });
    expect({ nodes: store.getState().nodes, edges: store.getState().edges }).toEqual(before);
    expect(store.temporal.getState().pastStates).toHaveLength(0);
  });

  it('a send right after stop runs normally', async () => {
    let calls = 0;
    const model: ChatModel = {
      generate: (_request, { signal } = {}) =>
        ++calls === 1
          ? new Promise((_resolve, reject) =>
              signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
            )
          : Promise.resolve({ text: 'second answer', toolCalls: [] }),
    };
    const session = createTestChatSession({ store, getModel: () => model });

    const first = session.send('one');
    session.stop();
    await first;
    await session.send('two');

    expect(lastAnswer(session)).toMatchObject({ text: 'second answer', end: { kind: 'done' } });
  });
});

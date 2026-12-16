/**
 * #271 — AI chat session (spec #249): what the panel shows. `send` adds the user's message and an
 * AI message that fills in as the response runs; one response at a time.
 * Public seam: `createChatSession` with a fake model, the real canvas tools and the real store.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { type ChatModel, type ChatModelReply } from '../src/ai/chat/index.ts';

const store = useProjectStore;

function scripted(...replies: ChatModelReply[]): ChatModel {
  let calls = 0;
  return { generate: async () => replies[calls++] ?? { text: 'out of script', toolCalls: [] } };
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

afterEach(disposeTestChatSessions);

describe('#271 chat session', () => {
  it('shows the user message, then the AI answer and how the response ended', async () => {
    const session = createTestChatSession({
      store,
      getModel: () =>
        scripted(
          { toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: 'Start' } }] },
          { text: 'Done.', toolCalls: [] },
        ),
    });

    await session.send('add a rectangle that says Start');

    const { messages, running } = session.state.get();
    expect(running).toBe(false);
    expect(messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'add a rectangle that says Start'],
      ['assistant', 'Done.'],
    ]);
    const answer = messages[1];
    expect(answer.role === 'assistant' && answer.end).toEqual({ kind: 'done' });
    expect(answer.role === 'assistant' && answer.batches.map((b) => b.result.ok)).toEqual([true]);
  });

  it('is running, with a status, while the model works; a second send meanwhile is ignored', async () => {
    let release!: (reply: ChatModelReply) => void;
    const model: ChatModel = { generate: () => new Promise((resolve) => (release = resolve)) };
    const session = createTestChatSession({ store, getModel: () => model });

    const first = session.send('one');
    await Promise.resolve();
    expect(session.state.get()).toMatchObject({ running: true, status: 'thinking' });
    await session.send('two');
    release({ text: 'answer', toolCalls: [] });
    await first;

    expect(session.state.get().messages.map((m) => m.text)).toEqual(['one', 'answer']);
    expect(session.state.get()).toMatchObject({ running: false, status: null });
  });

  it('ignores blank messages', async () => {
    const session = createTestChatSession({ store, getModel: () => scripted() });

    await session.send('   \n ');

    expect(session.state.get().messages).toEqual([]);
  });

  it('stop ends the running response as stopped', async () => {
    const model: ChatModel = {
      generate: (_request, { signal } = {}) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
        ),
    };
    const session = createTestChatSession({ store, getModel: () => model });

    const sending = session.send('long job');
    session.stop();
    await sending;

    const answer = session.state.get().messages[1];
    expect(answer.role === 'assistant' && answer.end).toEqual({ kind: 'stopped' });
    expect(session.state.get().running).toBe(false);
  });
});

/**
 * #267 — AI chat: multi-turn conversation and its scope (spec #249). The AI remembers earlier
 * turns of the same conversation; "New conversation" and switching project clear it; it is never
 * part of project data.
 * Public seam: `createChatSession` with a fake model, the real canvas tools and the real store.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { buildUnifiedProjectPayload } from '../src/utils/exportUtils.ts';
import {
  type ChatModel,
  type ChatModelReply,
  type ChatModelRequest,
} from '../src/ai/chat/index.ts';

const store = useProjectStore;

/** A fake model that records every request and answers from a script. */
function recording(...replies: ChatModelReply[]) {
  const requests: ChatModelRequest[] = [];
  const model: ChatModel = {
    generate: async (request) => {
      requests.push(structuredClone(request));
      return replies[requests.length - 1] ?? { text: 'ok', toolCalls: [] };
    },
  };
  return { model, requests };
}

const userTexts = (request: ChatModelRequest) =>
  request.conversation.filter((e) => e.role === 'user').map((e) => (e.role === 'user' ? e.text : ''));

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

afterEach(disposeTestChatSessions);

describe('#267 multi-turn conversation', () => {
  it('a second message is sent with the earlier turns, so "make it blue" can refer to the first', async () => {
    const { model, requests } = recording(
      { toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: 'Start' } }] },
      { text: 'Added a rectangle.', toolCalls: [] },
      { text: 'Made it blue.', toolCalls: [] },
    );
    const session = createTestChatSession({ store, getModel: () => model });

    await session.send('add a rectangle that says Start');
    await session.send('make it blue');

    const second = requests[2];
    expect(second.conversation.map((e) => e.role)).toEqual(['user', 'model', 'tool', 'model', 'user']);
    expect(userTexts(second)).toEqual(['add a rectangle that says Start', 'make it blue']);
    const firstAnswer = second.conversation[3];
    expect(firstAnswer.role === 'model' && firstAnswer.text).toBe('Added a rectangle.');
  });

  it('"New conversation" clears the messages and the history; the next message starts fresh', async () => {
    const { model, requests } = recording();
    const session = createTestChatSession({ store, getModel: () => model });
    await session.send('first');

    session.newConversation();
    expect(session.state.get().messages).toEqual([]);
    await session.send('second');

    expect(requests[1].conversation).toEqual([{ role: 'user', text: 'second' }]);
    expect(session.state.get().messages.map((m) => m.text)).toEqual(['second', 'ok']);
  });

  it('"New conversation" while the AI works stops it; the old turn never comes back', async () => {
    const requests: ChatModelRequest[] = [];
    let release: ((reply: ChatModelReply) => void) | null = null;
    const model: ChatModel = {
      generate: (request) => {
        requests.push(structuredClone(request));
        // The first call never answers by itself; later calls answer at once.
        if (requests.length === 1) return new Promise((resolve) => (release = resolve));
        return Promise.resolve({ text: 'fresh', toolCalls: [] });
      },
    };
    const session = createTestChatSession({ store, getModel: () => model });

    const old = session.send('old request');
    await Promise.resolve();
    session.newConversation();
    const fresh = session.send('new request');
    release!({ text: 'late answer', toolCalls: [] });
    await Promise.all([old, fresh]);
    await session.send('follow-up');

    expect(session.state.get()).toMatchObject({ running: false, status: null });
    expect(session.state.get().messages.map((m) => m.text)).toEqual(['new request', 'fresh', 'follow-up', 'fresh']);
    expect(userTexts(requests[2])).toEqual(['new request', 'follow-up']);
  });

  it('a turn stopped before its tool calls ran leaves no unanswered tool call in the history', async () => {
    const { model, requests } = recording(
      { toolCalls: [{ name: 'create_image', args: { assetId: 'a1' } }] },
      { text: 'ok', toolCalls: [] },
    );
    let finishLoading!: () => void;
    let loading!: () => void;
    const loadStarted = new Promise<void>((resolve) => (loading = resolve));
    const session = createTestChatSession({
      store,
      getModel: () => model,
      loadAssets: () => {
        loading();
        return new Promise((resolve) => (finishLoading = () => resolve(new Map())));
      },
    });

    const first = session.send('add the logo');
    await loadStarted;
    session.stop(); // while the Assets load, before the tool calls run
    finishLoading();
    await first;
    await session.send('never mind, add a title');

    const conversation = requests[1].conversation;
    const unanswered = conversation.some(
      (entry, i) => entry.role === 'model' && entry.toolCalls.length > 0 && conversation[i + 1]?.role !== 'tool',
    );
    expect(unanswered).toBe(false);
    expect(userTexts(requests[1])).toEqual(['add the logo', 'never mind, add a title']);
  });

  it('opening another project clears the conversation; reloading the same project keeps it', async () => {
    const { model, requests } = recording();
    const session = createTestChatSession({ store, getModel: () => model });
    const open = (id: string) => {
      const s = store.getState();
      s.setProject({ ...s.project, id }, s.pages, s.nodes, s.edges, s.boards);
    };

    await session.send('first');
    open(store.getState().project.id); // the same project shown again (e.g. saved in another tab)
    expect(session.state.get().messages).toHaveLength(2);

    open('another-project');
    expect(session.state.get().messages).toEqual([]);
    await session.send('second');
    expect(requests.at(-1)!.conversation).toEqual([{ role: 'user', text: 'second' }]);
  });

  it('a disposed session stops following the store: opening another project no longer touches it', async () => {
    const { model } = recording();
    const session = createTestChatSession({ store, getModel: () => model });
    await session.send('first');

    session.dispose();
    const s = store.getState();
    s.setProject({ ...s.project, id: 'another-project' }, s.pages, s.nodes, s.edges, s.boards);

    expect(session.state.get().messages).toHaveLength(2);
  });

  it('the conversation is never part of project data (the .neuro.json payload)', async () => {
    const { model } = recording({ text: 'secret-answer-7f3', toolCalls: [] });
    const session = createTestChatSession({ store, getModel: () => model });

    await session.send('secret-question-7f3');

    const saved = JSON.stringify(buildUnifiedProjectPayload(store.getState()));
    expect(saved).not.toContain('secret-question-7f3');
    expect(saved).not.toContain('secret-answer-7f3');
  });

  it('every model call carries the system prompt that asks for an answer in the user\'s language', async () => {
    const { model, requests } = recording();
    const session = createTestChatSession({ store, getModel: () => model });

    await session.send('把它改成藍色');

    expect(requests[0].system).toMatch(/answer in the language the user writes in/i);
  });
});

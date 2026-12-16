/**
 * #280 — MindMap topic right-click "AI expand" (spec #251): the request is prefilled in the AI chat
 * input (not sent), and sending it attaches the topic's context for the model only.
 * Public seams: `topicExpansionAvailability`, `describeTopicExpansion` (what the model is told), `requestTopicExpansion` / `sendAiChatDraft` with the
 * real store, the real chat session and a fake model, and `createGeminiChatModel` with a fake fetch.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, type CanvasToolCall } from '../src/canvasTools/index.ts';
import { resolveMindMapByPath } from '../src/engine/mindmap/mindmapDocumentEngine.ts';
import { describeTopicExpansion, topicExpansionAvailability, topicExpansionContext } from '../src/ai/chat/topicExpansion.ts';
import { aiChatDraft, requestTopicExpansion, sendAiChatDraft } from '../src/components/aiChat/aiChatDraft.ts';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import type { ChatModel, ChatModelReply, ChatModelRequest, ChatSession } from '../src/ai/chat/index.ts';
import { aiChatPanelOpen } from '../src/components/aiChat/aiChatPanelState.ts';
import { setLanguagePreference } from '../src/i18n/index.ts';
import { createGeminiChatModel } from '../src/ai/gemini/geminiChatModel.ts';

const store = useProjectStore;

function resultOf(...calls: CanvasToolCall[]): Record<string, any> {
  const batch = executeCanvasToolCalls(store, calls);
  if (!batch.ok) throw new Error(`batch failed: ${JSON.stringify(batch.results)}`);
  const last = batch.results[batch.results.length - 1];
  if (last.status !== 'ok') throw new Error('expected ok');
  return last.result;
}

/** Center → [Food → [Fruit, Bread, Cheese], Travel]; returns the ids. */
function ideasMap() {
  const { id, rootId } = resultOf({ name: 'create_mindmap', args: { text: 'Center' } });
  const { children } = resultOf({
    name: 'add_mindmap_children',
    args: {
      mindmapId: id,
      parentId: rootId,
      children: [{ text: 'Food', children: [{ text: 'Fruit' }, { text: 'Bread' }, { text: 'Cheese' }] }, { text: 'Travel' }],
    },
  });
  store.temporal.getState().clear();
  return {
    id,
    rootId,
    food: children[0].id as string,
    fruit: children[0].children[0].id as string,
    travel: children[1].id as string,
  };
}

const childrenOf = (mindmapId: string, parentId: string) => {
  const doc = resolveMindMapByPath(store.getState().nodes, [mindmapId])!.doc;
  return doc.edges.filter((e) => e.source === parentId && (e.data as any)?.mindMapEdgeKind !== 'connector').map((e) => e.target);
};

/** A fake model that answers with `replies` in turn and records every request. */
function scripted(...replies: ChatModelReply[]): { model: ChatModel; requests: ChatModelRequest[] } {
  const requests: ChatModelRequest[] = [];
  let calls = 0;
  return {
    requests,
    model: {
      generate: async (request) => {
        requests.push(structuredClone(request));
        return replies[calls++] ?? { text: 'Done.', toolCalls: [] };
      },
    },
  };
}

/** Sends the draft and waits until the response is over. */
async function sendDraft(session: ChatSession) {
  sendAiChatDraft(session);
  while (session.state.get().running) await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(disposeTestChatSessions);

beforeEach(() => {
  setLanguagePreference('en');
  aiChatPanelOpen.set(false);
  aiChatDraft.clear();
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
});

describe('#280 AI expand: when the menu item is enabled', () => {
  it('is enabled for a topic of a MindMap on the Page', () => {
    const map = ideasMap();
    expect(topicExpansionAvailability(store.getState(), [map.id], map.food)).toBe('enabled');
  });

  it('is disabled when the topic is locked', () => {
    const map = ideasMap();
    resultOf({ name: 'update_mindmap_node', args: { mindmapId: map.id, id: map.food, locked: true } });
    expect(topicExpansionAvailability(store.getState(), [map.id], map.food)).toBe('locked');
  });

  it('is disabled when the MindMap holding the topic is locked', () => {
    const map = ideasMap();
    store.getState().setNodeLocked(map.id, true);
    expect(topicExpansionAvailability(store.getState(), [map.id], map.food)).toBe('locked');
  });

  it('is not offered inside a MindMap nested in another object (the AI cannot reach it)', () => {
    const map = ideasMap();
    expect(topicExpansionAvailability(store.getState(), ['someDiagram', map.id], map.food)).toBe('unsupported');
  });
});

describe('#280 AI expand: the prefilled request', () => {
  it('opens the AI chat panel and prefills a request to expand the topic, with the default numbers; nothing is sent', () => {
    const map = ideasMap();

    requestTopicExpansion({ mindmapId: map.id, nodeId: map.food });

    expect(aiChatPanelOpen.get()).toBe(true);
    const draft = aiChatDraft.state.get();
    expect(draft.text).toBe('Expand "Food" with at most 5 new ideas, 1 level deep.');
    expect(draft.targets).toEqual([{ mindmapId: map.id, nodeId: map.food }]);
    expect(draft.focusRequest).toBeGreaterThan(0);
  });

  it('writes the request in the interface language', () => {
    const map = ideasMap();
    setLanguagePreference('zh-TW');

    requestTopicExpansion({ mindmapId: map.id, nodeId: map.food });

    expect(aiChatDraft.state.get().text).toBe('延伸「Food」：往下長 1 層，最多 5 個想法。');
  });

  it('appends the request on a new line after text already in the input', () => {
    const map = ideasMap();
    aiChatDraft.setText('Keep it short');

    requestTopicExpansion({ mindmapId: map.id, nodeId: map.travel });

    expect(aiChatDraft.state.get().text).toBe('Keep it short\nExpand "Travel" with at most 5 new ideas, 1 level deep.');
  });
});

describe('#280 AI expand: sending the request', () => {
  it("sends the request with the topic's id, path, siblings and existing children for the model only", async () => {
    const map = ideasMap();
    const { model, requests } = scripted();
    const session = createTestChatSession({ store, getModel: () => model });
    requestTopicExpansion({ mindmapId: map.id, nodeId: map.food });
    aiChatDraft.setText(aiChatDraft.state.get().text.replace('at most 5', 'at most 3'));

    await sendDraft(session);

    const user = requests[0].conversation[0];
    expect(user).toMatchObject({ role: 'user', text: 'Expand "Food" with at most 3 new ideas, 1 level deep.' });
    expect(user.role === 'user' && user.context).toBe(
      describeTopicExpansion({
      mindmapId: map.id,
      topic: { id: map.food, text: 'Food' },
      pathFromCentralTopic: [{ id: map.rootId, text: 'Center' }],
      siblings: [{ id: map.travel, text: 'Travel' }],
      existingChildren: [
        { id: map.fruit, text: 'Fruit' },
        { id: childrenOf(map.id, map.food)[1], text: 'Bread' },
        { id: childrenOf(map.id, map.food)[2], text: 'Cheese' },
      ],
      })
    );
    // Not in the transcript, and the input is empty again
    expect(session.state.get().messages[0]).toEqual({ id: 'm1', role: 'user', text: 'Expand "Food" with at most 3 new ideas, 1 level deep.' });
    expect(aiChatDraft.state.get()).toMatchObject({ text: '', targets: [] });
  });

  it('a plain message carries no topic context', async () => {
    ideasMap();
    const { model, requests } = scripted();
    const session = createTestChatSession({ store, getModel: () => model });
    aiChatDraft.setText('hello');

    await sendDraft(session);

    expect(requests[0].conversation[0]).toEqual({ role: 'user', text: 'hello' });
  });

  it('sends no topic context once the prefilled request is replaced by other text', async () => {
    const map = ideasMap();
    const { model, requests } = scripted();
    const session = createTestChatSession({ store, getModel: () => model });
    requestTopicExpansion({ mindmapId: map.id, nodeId: map.food });
    aiChatDraft.setText('');
    aiChatDraft.setText('What is on this page?');

    await sendDraft(session);

    expect(requests[0].conversation[0]).toEqual({ role: 'user', text: 'What is on this page?' });
  });

  it('keeps only the topics whose request is still in the input', async () => {
    const map = ideasMap();
    const { model, requests } = scripted();
    const session = createTestChatSession({ store, getModel: () => model });
    requestTopicExpansion({ mindmapId: map.id, nodeId: map.food });
    requestTopicExpansion({ mindmapId: map.id, nodeId: map.travel });
    expect(aiChatDraft.state.get().targets).toHaveLength(2);

    // The user deletes the first line (the "Food" request) and keeps the "Travel" one.
    aiChatDraft.setText(aiChatDraft.state.get().text.split('\n')[1]);
    expect(aiChatDraft.state.get().targets).toEqual([{ mindmapId: map.id, nodeId: map.travel }]);

    await sendDraft(session);

    const user = requests[0].conversation[0];
    const context = user.role === 'user' ? user.context : undefined;
    expect(context).toBe(topicExpansionContext(store.getState(), { mindmapId: map.id, nodeId: map.travel }));
  });

  it('forgets the topics when the input is emptied', () => {
    const map = ideasMap();
    requestTopicExpansion({ mindmapId: map.id, nodeId: map.food });

    aiChatDraft.setText('');

    expect(aiChatDraft.state.get().targets).toEqual([]);
  });

  it('grows the new topics under the topic in one Undo step', async () => {
    const map = ideasMap();
    const ideas = ['Pasta', 'Rice', 'Soup', 'Salad', 'Pie'];
    const { model } = scripted({
      toolCalls: [
        {
          name: 'add_mindmap_children',
          args: { mindmapId: map.id, parentId: map.travel, children: ideas.map((text) => ({ text })) },
        },
      ],
    });
    const session = createTestChatSession({ store, getModel: () => model });
    requestTopicExpansion({ mindmapId: map.id, nodeId: map.travel });

    await sendDraft(session);

    expect(childrenOf(map.id, map.travel)).toHaveLength(5);
    expect(store.temporal.getState().pastStates).toHaveLength(1);
    const answer = session.state.get().messages[1];
    expect(answer.role === 'assistant' && session.responseUndoState(answer.id)).toBe('available');
  });
});

describe('#280 AI expand: Gemini', () => {
  it("sends the app's context as a second part of the user's turn", async () => {
    const bodies: any[] = [];
    const fetch = (async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)).body);
      return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] });
    }) as unknown as typeof globalThis.fetch;

    await createGeminiChatModel({ fetch }).generate({
      system: 'sys',
      canvas: { page: { id: 'p1', name: 'Page 1' }, objects: [], connectors: [], logicalGroups: [] },
      conversation: [{ role: 'user', text: 'Expand "Food"', context: 'App context: topic n1' }],
      tools: [],
    });

    expect(bodies[0].contents).toEqual([{ role: 'user', parts: [{ text: 'Expand "Food"' }, { text: 'App context: topic n1' }] }]);
  });
});

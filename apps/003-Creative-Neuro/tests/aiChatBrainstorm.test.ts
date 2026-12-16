/**
 * #283 — Brainstorming in the chat (spec #251): with a MindMap topic selected the AI grows ideas
 * out of it; with nothing selected it first creates a central topic. The whole subtree is added in
 * one call, laid out by the MindMap, as one Undo step.
 * Public seam: `runChatResponse` with a scripted fake model, the real canvas tools and the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  runChatResponse,
  SYSTEM_PROMPT,
  type ChatModel,
  type ChatModelReply,
  type ChatModelRequest,
  type ConversationEntry,
} from '../src/ai/chat/index.ts';
import { executeCanvasToolCalls, readCanvas, type MindMapTopicSummary } from '../src/canvasTools/index.ts';

const store = useProjectStore;

type Step = ChatModelReply | ((request: ChatModelRequest) => ChatModelReply);

/** A model that answers from a script, one reply per call, and keeps the requests it got. */
function scriptedModel(...replies: Step[]): ChatModel & { requests: ChatModelRequest[] } {
  const requests: ChatModelRequest[] = [];
  return {
    requests,
    async generate(request) {
      requests.push(request);
      const next = replies[requests.length - 1];
      if (!next) throw new Error(`the script has no reply #${requests.length}`);
      return typeof next === 'function' ? next(request) : next;
    },
  };
}

const done: ChatModelReply = { text: 'Done.', toolCalls: [] };

async function respond(userText: string, history: readonly ConversationEntry[], ...replies: Step[]) {
  const model = scriptedModel(...replies, done);
  const result = await runChatResponse({ store, model, userText, history });
  expect(result.end).toEqual({ kind: 'done' });
  return { ...result, requests: model.requests };
}

function mindMapsOnPage() {
  const s = store.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'mindmap');
}

/** The MindMap's topic tree as read_canvas reports it (central topic first). */
const tree = (mindmapId: string) => readCanvas(store, { mindmapId }).mindmap!.topics;

/** Topic texts as a nested outline, for comparing structure. */
type Outline = Array<string | [string, Outline]>;
const outline = (topics: readonly MindMapTopicSummary[] = []): Outline =>
  topics.map((t) => (t.children ? [t.text ?? '', outline(t.children)] : t.text ?? ''));

const find = (topics: readonly MindMapTopicSummary[], text: string): MindMapTopicSummary | undefined => {
  for (const topic of topics) {
    if (topic.text === text) return topic;
    const inner = find(topic.children ?? [], text);
    if (inner) return inner;
  }
  return undefined;
};

/** A MindMap "Product launch" → Marketing (→ Ads), Sales, made by hand (outside any response). */
function launchMindMap() {
  const batch = executeCanvasToolCalls(store, [
    { name: 'create_mindmap', args: { ref: 'm', text: 'Product launch' } },
    {
      name: 'add_mindmap_children',
      args: { mindmapId: 'm', children: [{ text: 'Marketing', children: [{ text: 'Ads' }] }, { text: 'Sales' }] },
    },
  ]);
  expect(batch.ok).toBe(true);
  const [mindMap] = mindMapsOnPage();
  const topics = tree(mindMap.id);
  return { mindmapId: mindMap.id, marketing: find(topics, 'Marketing')!.id, rootId: topics[0].id };
}

function selectTopic(mindmapId: string, topicId: string) {
  store.getState().setActiveMindMapSelection({
    mindmapPath: [mindmapId],
    nodeIds: [topicId],
    edgeIds: [],
    summaryIds: [],
    boundaryIds: [],
    editingItemId: null,
    editingInitialValue: null,
  });
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.getState().setActiveMindMapSelection(null);
  store.temporal.getState().clear();
});

describe('#283 what the AI sees when a MindMap topic is selected', () => {
  it('gets the whole topic tree with the selected topic marked: theme, path, siblings and existing children', async () => {
    const { mindmapId, marketing } = launchMindMap();
    selectTopic(mindmapId, marketing);

    const { requests } = await respond('brainstorm more ideas here', []);

    const mindmap = requests[0].canvas.mindmap;
    expect(mindmap?.id).toBe(mindmapId);
    expect(outline(mindmap!.topics)).toEqual([['Product launch', [['Marketing', ['Ads']], 'Sales']]]);
    expect(find(mindmap!.topics, 'Marketing')!.selected).toBe(true);
    expect(find(mindmap!.topics, 'Sales')!.selected).toBeUndefined();
  });

  it('gets no MindMap tree when no topic is selected', async () => {
    launchMindMap();

    const { requests } = await respond('brainstorm', []);

    expect(requests[0].canvas.mindmap).toBeUndefined();
  });
});

describe('#283 the system prompt guides brainstorming', () => {
  it('has a Brainstorming part under Drawing with the default of 1 level and at most 5 ideas', () => {
    const drawing = SYSTEM_PROMPT.slice(SYSTEM_PROMPT.indexOf('## Drawing'));
    const brainstorming = drawing.slice(drawing.indexOf('### Brainstorming'));
    expect(drawing).toContain('### Brainstorming');
    expect(brainstorming).toMatch(/1 level/);
    expect(brainstorming).toMatch(/at most 5 ideas/);
  });
});

describe('#283 growing ideas in one step', () => {
  it('adds the requested number of ideas below the selected topic, after its existing children', async () => {
    const { mindmapId, marketing } = launchMindMap();
    selectTopic(mindmapId, marketing);
    const ideas = ['Social', 'Email', 'Events'].map((text) => ({ text }));

    await respond('give me 3 more marketing ideas', [], {
      toolCalls: [{ name: 'add_mindmap_children', args: { mindmapId, parentId: marketing, children: ideas } }],
    });

    expect(outline(tree(mindmapId))).toEqual([
      ['Product launch', [['Marketing', ['Ads', 'Social', 'Email', 'Events']], 'Sales']],
    ]);
  });

  it('adds several levels at once ("each idea 2 more") as one Undo step', async () => {
    const { mindmapId, marketing } = launchMindMap();
    selectTopic(mindmapId, marketing);
    const pastBefore = store.temporal.getState().pastStates.length;
    const children = ['Social', 'Email'].map((text) => ({
      text,
      children: [{ text: `${text} A` }, { text: `${text} B` }],
    }));

    await respond('2 ideas, and each idea 2 more', [], {
      toolCalls: [{ name: 'add_mindmap_children', args: { mindmapId, parentId: marketing, children } }],
    });

    expect(outline(tree(mindmapId))).toEqual([
      [
        'Product launch',
        [['Marketing', ['Ads', ['Social', ['Social A', 'Social B']], ['Email', ['Email A', 'Email B']]]], 'Sales'],
      ],
    ]);
    expect(store.temporal.getState().pastStates.length).toBe(pastBefore + 1);

    store.getState().undo();
    expect(outline(tree(mindmapId))).toEqual([['Product launch', [['Marketing', ['Ads']], 'Sales']]]);
  });

  it('with nothing selected, creates the central topic first and grows ideas from it, all in one Undo step', async () => {
    await respond('brainstorm ways to save energy', [], {
      toolCalls: [
        { name: 'create_mindmap', args: { ref: 'm', text: 'Save energy' } },
        {
          name: 'add_mindmap_children',
          args: { mindmapId: 'm', children: ['Lights', 'Heating', 'Transport', 'Appliances', 'Water'].map((text) => ({ text })) },
        },
      ],
    });

    const [mindMap] = mindMapsOnPage();
    expect(outline(tree(mindMap.id))).toEqual([['Save energy', ['Lights', 'Heating', 'Transport', 'Appliances', 'Water']]]);
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.getState().undo();
    expect(mindMapsOnPage()).toHaveLength(0);
  });

  it('can keep growing from an idea added in the previous response', async () => {
    const { mindmapId, marketing } = launchMindMap();
    selectTopic(mindmapId, marketing);
    const first = await respond('2 marketing ideas', [], {
      toolCalls: [
        { name: 'add_mindmap_children', args: { mindmapId, parentId: marketing, children: [{ text: 'Social' }, { text: 'Email' }] } },
      ],
    });

    // The next response finds the new topic's id in the previous tool result.
    await respond('expand Social with 2 ideas', first.added, (request) => {
      const results = request.conversation.find((e) => e.role === 'tool');
      if (results?.role !== 'tool') throw new Error('no tool results in the history');
      const social = (results.results[0].response as { result: { ids: string[] } }).result.ids[0];
      return {
        toolCalls: [
          { name: 'add_mindmap_children', args: { mindmapId, parentId: social, children: [{ text: 'Video' }, { text: 'Posts' }] } },
        ],
      };
    });

    expect(outline(tree(mindmapId))).toEqual([
      ['Product launch', [['Marketing', ['Ads', ['Social', ['Video', 'Posts']], 'Email']], 'Sales']],
    ]);
  });
});

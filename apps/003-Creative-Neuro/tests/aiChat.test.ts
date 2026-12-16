/**
 * #271 — AI chat module (spec #249): one response = read the canvas → call the model → run the
 * canvas tools → hand the results back → repeat until final text or the step limit.
 * Public seam: `runChatResponse` with a scripted fake model, the real canvas tools and the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  runChatResponse,
  type ChatEvent,
  type ChatModel,
  type ChatModelReply,
  type ChatModelRequest,
} from '../src/ai/chat/index.ts';

const store = useProjectStore;

/** A model that answers from a script, one reply per call, and remembers what it was asked. */
function scriptedModel(...replies: Array<ChatModelReply | ((request: ChatModelRequest) => ChatModelReply)>) {
  const requests: ChatModelRequest[] = [];
  const model: ChatModel = {
    async generate(request) {
      requests.push(structuredClone(request));
      const next = replies[requests.length - 1];
      if (!next) throw new Error(`the script has no reply #${requests.length}`);
      return typeof next === 'function' ? next(request) : next;
    },
  };
  return { model, requests };
}

function activePage() {
  const s = store.getState();
  return s.pages[s.activePageId];
}

function nodesWithLabel(label: string) {
  const s = store.getState();
  return activePage().nodeIds.map((id) => s.nodes[id]).filter((node) => node?.data.label === label);
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.temporal.getState().clear();
});

describe('#271 chat module: one response', () => {
  it('adds a rectangle that says Start, then reports the model\'s final text; ⌘Z undoes it', async () => {
    const { model } = scriptedModel(
      { toolCalls: [{ name: 'create_shape', args: { shape: 'rectangle', text: 'Start' } }] },
      { text: 'Done: I added a rectangle that says Start.', toolCalls: [] },
    );
    const events: ChatEvent[] = [];

    const result = await runChatResponse({
      store,
      model,
      userText: 'add a rectangle that says Start',
      onEvent: (event) => events.push(event),
    });

    expect(result.end).toEqual({ kind: 'done' });
    const [rect] = nodesWithLabel('Start');
    expect(rect?.data.shapeType).toBe('rectangle');
    expect(events.filter((e) => e.type === 'text')).toEqual([
      { type: 'text', text: 'Done: I added a rectangle that says Start.' },
    ]);

    store.getState().undo();
    expect(nodesWithLabel('Start')).toEqual([]);
  });
});

function okId(request: ChatModelRequest, nth = 0): string {
  const results = request.conversation.filter((e) => e.role === 'tool').at(-1);
  if (results?.role !== 'tool') throw new Error('no tool results yet');
  const response = results.results[nth].response as { status: string; result?: { id?: string } };
  if (response.status !== 'ok' || !response.result?.id) throw new Error(`call ${nth} did not succeed: ${JSON.stringify(response)}`);
  return response.result.id;
}

describe('#271 chat module: multi-step responses', () => {
  it('creates two Shapes, then connects them using the IDs the previous step returned', async () => {
    let start = '';
    let end = '';
    const { model } = scriptedModel(
      {
        toolCalls: [
          { name: 'create_shape', args: { text: 'Start', x: 0, y: 0 } },
          { name: 'create_shape', args: { text: 'End', x: 400, y: 0 } },
        ],
      },
      (request) => {
        start = okId(request, 0);
        end = okId(request, 1);
        return { toolCalls: [{ name: 'create_connector', args: { sourceId: start, targetId: end } }] };
      },
      { text: 'Connected Start to End.', toolCalls: [] },
    );
    const batches: ChatEvent[] = [];

    const result = await runChatResponse({
      store,
      model,
      userText: 'draw Start → End',
      onEvent: (e) => e.type === 'toolBatch' && batches.push(e),
    });

    expect(result.end).toEqual({ kind: 'done' });
    const edges = Object.values(store.getState().edges).filter((edge) => edge.source === start);
    expect(edges.map((edge) => edge.target)).toEqual([end]);
    expect(batches).toHaveLength(2);
    // Each batch is its own Undo step.
    expect(store.temporal.getState().pastStates).toHaveLength(2);
  });

  it('reads the canvas again before each model call, so an edit the user makes between steps is seen', async () => {
    let userShapeId = '';
    const { model, requests } = scriptedModel(
      { toolCalls: [{ name: 'create_shape', args: { text: 'AI made this' } }] },
      { text: 'ok', toolCalls: [] },
    );
    const original = model.generate.bind(model);
    model.generate = async (request, options) => {
      const reply = await original(request, options);
      if (requests.length === 1) {
        // The user edits the canvas while the model is "thinking" about step 1.
        const batch = (await import('../src/canvasTools/index.ts')).executeCanvasToolCalls(store, [
          { name: 'create_shape', args: { text: 'User made this' } },
        ]);
        userShapeId = batch.results[0].status === 'ok' ? (batch.results[0].result.id as string) : '';
      }
      return reply;
    };

    await runChatResponse({ store, model, userText: 'go' });

    const texts = (r: ChatModelRequest) => r.canvas.objects.map((o) => o.text);
    expect(texts(requests[0])).not.toContain('User made this');
    expect(texts(requests[1])).toEqual(expect.arrayContaining(['User made this', 'AI made this']));
    expect(requests[1].canvas.objects.some((o) => o.id === userShapeId)).toBe(true);
  });

  it('tells the model what is selected', async () => {
    const [firstId] = activePage().nodeIds;
    store.getState().setSelectedNodes([firstId]);
    const { model, requests } = scriptedModel({ text: 'You selected one object.', toolCalls: [] });

    await runChatResponse({ store, model, userText: 'what is selected?' });

    expect(requests[0].canvas.objects.filter((o) => o.selected).map((o) => o.id)).toEqual([firstId]);
  });

  it('stops at the step limit and says so', async () => {
    const keepGoing = (): ChatModelReply => ({ toolCalls: [{ name: 'create_shape', args: { text: 'again' } }] });
    const { model, requests } = scriptedModel(keepGoing, keepGoing, keepGoing, keepGoing);

    const result = await runChatResponse({ store, model, userText: 'loop forever', maxModelCalls: 3 });

    expect(result.end).toEqual({ kind: 'step-limit', limit: 3 });
    expect(requests).toHaveLength(3);
  });

  it('changes only the current Page of the open project', async () => {
    const s = store.getState();
    const otherPages = Object.values(s.pages).filter((page) => page.id !== s.activePageId);
    expect(otherPages.length).toBeGreaterThan(0);
    const before = structuredClone(otherPages);
    const { model } = scriptedModel(
      { toolCalls: [{ name: 'create_shape', args: { text: 'here' } }] },
      { text: 'done', toolCalls: [] },
    );

    await runChatResponse({ store, model, userText: 'add one' });

    expect(nodesWithLabel('here')).toHaveLength(1);
    const after = store.getState();
    expect(before.map((page) => after.pages[page.id])).toEqual(before);
  });

  it('stops without touching the canvas when the open project changes during the response', async () => {
    const { model } = scriptedModel(() => {
      const s = store.getState();
      s.setProject({ ...s.project, id: 'another-project' }, s.pages, s.nodes, s.edges, s.boards);
      return { toolCalls: [{ name: 'create_shape', args: { text: 'wrong project' } }] };
    });

    const result = await runChatResponse({ store, model, userText: 'add one' });

    expect(result.end).toEqual({ kind: 'project-changed' });
    expect(nodesWithLabel('wrong project')).toEqual([]);
  });
});

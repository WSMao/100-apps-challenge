/**
 * #279 — Creating drawings from a description (spec #251): a Diagram the AI creates in a response is
 * always laid out by the Diagram's Auto Layout (the AI only picks options such as the direction),
 * Frames (subgraphs) split complex flows, and the Mermaid text follows what the AI drew.
 * Public seam: `runChatResponse` with a scripted fake model, the real canvas tools and the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { runChatResponse, type ChatEvent, type ChatModel, type ChatModelReply, type ChatModelRequest } from '../src/ai/chat/index.ts';
import { executeCanvasToolCalls, readCanvas, type CanvasToolCall } from '../src/canvasTools/index.ts';
import { parseMermaid, validateFlowchartMermaidSyntax } from '../src/engine/index.ts';
import type { DiagramDocument } from '../src/types/index.ts';

const store = useProjectStore;

/** A model that answers from a script, one reply per call. */
function scriptedModel(...replies: Array<ChatModelReply | ((request: ChatModelRequest) => ChatModelReply)>): ChatModel {
  let calls = 0;
  return {
    async generate(request) {
      const next = replies[calls++];
      if (!next) throw new Error(`the script has no reply #${calls}`);
      return typeof next === 'function' ? next(request) : next;
    },
  };
}

/** The id returned by call `nth` of the latest tool batch the model was told about. */
function okId(request: ChatModelRequest, nth = 0): string {
  const results = request.conversation.filter((e) => e.role === 'tool').at(-1);
  if (results?.role !== 'tool') throw new Error('no tool results yet');
  const response = results.results[nth].response as { status: string; result?: { id?: string } };
  if (response.status !== 'ok' || !response.result?.id) throw new Error(`call ${nth} failed: ${JSON.stringify(response)}`);
  return response.result.id;
}

const done: ChatModelReply = { text: 'Done.', toolCalls: [] };

async function respond(...replies: Array<ChatModelReply | ((request: ChatModelRequest) => ChatModelReply)>) {
  const result = await runChatResponse({ store, model: scriptedModel(...replies, done), userText: 'draw it' });
  expect(result.end).toEqual({ kind: 'done' });
  return result;
}

function diagramsOnPage() {
  const s = store.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'diagram');
}

const doc = (diagramId: string) => store.getState().nodes[diagramId].data.diagram as DiagramDocument;

/** The Diagram's inner objects by text, in the Diagram's own coordinates (as read_canvas reports them). */
function boxes(diagramId: string) {
  const objects = readCanvas(store, { diagramId }).diagram!.objects;
  return Object.fromEntries(objects.map((o) => [o.text ?? o.id, o]));
}

type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** A sign-up flow drawn in one batch, without coordinates and without asking for Auto Layout. */
const signUpFlow: CanvasToolCall[] = [
  { name: 'create_diagram', args: { ref: 'd', title: 'Sign-up' } },
  { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'a', text: 'Enter email' } },
  { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'b', text: 'Verify email' } },
  { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'c', text: 'Welcome' } },
  { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'a', targetId: 'b' } },
  { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'b', targetId: 'c' } },
];

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
});

describe('#279 a Diagram the AI creates is always laid out', () => {
  it('lays out a flow drawn without coordinates: steps follow the flow top to bottom and do not overlap', async () => {
    await respond({ toolCalls: signUpFlow });

    const [diagram] = diagramsOnPage();
    const { 'Enter email': a, 'Verify email': b, Welcome: c } = boxes(diagram.id);
    expect(overlap(a, b) || overlap(b, c) || overlap(a, c)).toBe(false);
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    expect(b.y + b.height).toBeLessThanOrEqual(c.y);
  });

  it('also lays out a Diagram drawn in a later step of the response, using the id the first step returned', async () => {
    await respond(
      { toolCalls: [{ name: 'create_diagram', args: { title: 'Sign-up' } }] },
      (request) => {
        const diagramId = okId(request);
        return { toolCalls: signUpFlow.slice(1).map((call) => ({ ...call, args: { ...call.args, diagramId } })) };
      },
    );

    const [diagram] = diagramsOnPage();
    const { 'Enter email': a, 'Verify email': b, Welcome: c } = boxes(diagram.id);
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    expect(b.y + b.height).toBeLessThanOrEqual(c.y);
  });

  it('keeps the direction the AI chose, even when it adds more steps after asking for the layout', async () => {
    await respond({
      toolCalls: [
        ...signUpFlow.slice(0, 3),
        { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'a', targetId: 'b' } },
        { name: 'auto_layout_diagram', args: { diagramId: 'd', direction: 'LR' } },
        { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'c', text: 'Welcome' } },
        { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'b', targetId: 'c' } },
      ],
    });

    const [diagram] = diagramsOnPage();
    const { 'Enter email': a, 'Verify email': b, Welcome: c } = boxes(diagram.id);
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x);
  });

  it('is one Undo step together with the drawing: one Undo removes the whole Diagram', async () => {
    await respond({ toolCalls: signUpFlow });
    expect(diagramsOnPage()).toHaveLength(1);
    expect(store.temporal.getState().pastStates).toHaveLength(1);

    store.getState().undo();
    expect(diagramsOnPage()).toHaveLength(0);
  });

  it('does not fail the AI\'s batch when there is nothing left to lay out (the Diagram was deleted again)', async () => {
    const events: ChatEvent[] = [];
    const result = await runChatResponse({
      store,
      model: scriptedModel(
        { toolCalls: [...signUpFlow, { name: 'delete_objects', args: { ids: ['d'] } }] },
        done,
      ),
      userText: 'draw it, then remove it',
      onEvent: (event) => events.push(event),
    });

    expect(result.end).toEqual({ kind: 'done' });
    const batch = events.find((e) => e.type === 'toolBatch');
    expect(batch?.type === 'toolBatch' && batch.result.ok).toBe(true);
    expect(diagramsOnPage()).toHaveLength(0);
  });

  it('leaves a Diagram that was already on the Page where the user put things, when the AI adds to it', async () => {
    const batch = executeCanvasToolCalls(store, [
      { name: 'create_diagram', args: { ref: 'd' } },
      { name: 'create_diagram_node', args: { diagramId: 'd', text: 'Mine', x: 300, y: 250 } },
    ]);
    const diagramId = batch.results[0].status === 'ok' ? (batch.results[0].result.id as string) : '';

    await respond({ toolCalls: [{ name: 'create_diagram_node', args: { diagramId, text: 'Added', x: 40, y: 40 } }] });

    expect(boxes(diagramId).Mine).toMatchObject({ x: 300, y: 250 });
    expect(boxes(diagramId).Added).toMatchObject({ x: 40, y: 40 });
  });
});

describe('#279 Frames and the Mermaid text', () => {
  it('splits a flow into a Frame (subgraph) that still holds its steps after the layout', async () => {
    await respond({
      toolCalls: [
        ...signUpFlow,
        { name: 'create_diagram_frame', args: { diagramId: 'd', title: 'Account', ids: ['a', 'b'] } },
      ],
    });

    const [diagram] = diagramsOnPage();
    const { Account: frame, 'Enter email': a, 'Verify email': b, Welcome: c } = boxes(diagram.id);
    const inside = (box: Box) =>
      box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width && box.y + box.height <= frame.y + frame.height;
    expect([inside(a), inside(b), inside(c)]).toEqual([true, true, false]);
    expect(overlap(frame, c)).toBe(false);
  });

  it('shows what the AI drew in the Diagram\'s Mermaid text: steps, Connectors and the subgraph', async () => {
    await respond({
      toolCalls: [
        ...signUpFlow,
        { name: 'create_diagram_frame', args: { diagramId: 'd', title: 'Account', ids: ['a', 'b'] } },
      ],
    });

    const [diagram] = diagramsOnPage();
    const code = doc(diagram.id).mermaidCode ?? '';
    expect(validateFlowchartMermaidSyntax(code)).toBeNull();
    const parsed = parseMermaid(code);
    const label = (id: string) => parsed.nodes.find((n) => n.id === id)?.label;
    expect(parsed.nodes.map((n) => n.label).sort()).toEqual(['Enter email', 'Verify email', 'Welcome']);
    expect(parsed.edges.map((e) => `${label(e.source)} -> ${label(e.target)}`).sort()).toEqual([
      'Enter email -> Verify email',
      'Verify email -> Welcome',
    ]);
    expect(parsed.subgraphs.map((sub) => ({ title: sub.title, members: sub.nodeIds.map(label).sort() }))).toEqual([
      { title: 'Account', members: ['Enter email', 'Verify email'] },
    ]);
  });
});

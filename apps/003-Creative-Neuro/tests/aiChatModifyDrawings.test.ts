/**
 * #282 — Changing drawings with natural language (spec #251): the AI changes only what was asked,
 * keeps the user's own positions and Style, re-lays out when asked for a new direction, leaves
 * locked objects alone (and the response names them), and puts a step it adds to an existing
 * Diagram next to the step it follows without moving anything else.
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
  type ConversationEntry,
} from '../src/ai/chat/index.ts';
import { executeCanvasToolCalls, readCanvas, type CanvasToolCall } from '../src/canvasTools/index.ts';
import { lockRefusals } from '../src/ai/chat/canvasChanges.ts';

const store = useProjectStore;

type Reply = ChatModelReply | ((request: ChatModelRequest) => ChatModelReply);

/** A model that answers from a script, one reply per call; it records every request it got. */
function scriptedModel(...replies: Reply[]): ChatModel & { requests: ChatModelRequest[] } {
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

/** One response to `userText`; returns its events and the conversation entries it added. */
async function respond(userText: string, replies: Reply[], history?: readonly ConversationEntry[]) {
  const events: ChatEvent[] = [];
  const model = scriptedModel(...replies, done);
  const result = await runChatResponse({ store, model, userText, history, onEvent: (e) => events.push(e) });
  expect(result.end).toEqual({ kind: 'done' });
  return { ...result, events, model };
}

type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The Diagram's inner objects by text, as read_canvas reports them (Diagram coordinates, Style). */
function inside(diagramId: string) {
  const objects = readCanvas(store, { diagramId }).diagram!.objects;
  return Object.fromEntries(objects.map((o) => [o.text ?? o.id, o]));
}

/** Connectors of the Diagram as "source text -> target text". */
function links(diagramId: string) {
  const { objects, connectors } = readCanvas(store, { diagramId }).diagram!;
  const text = (id: string) => objects.find((o) => o.id === id)?.text;
  return connectors.map((c) => `${text(c.sourceId)} -> ${text(c.targetId)}`).sort();
}

/**
 * A sign-up flow the user drew and arranged by hand (top to bottom, own positions and Style), as it
 * is on the Page before the conversation starts. Returns the ids by step text.
 */
function userDrawnFlow() {
  const calls: CanvasToolCall[] = [
    { name: 'create_diagram', args: { ref: 'd', title: 'Sign-up' } },
    { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'a', text: 'Log in', x: 100, y: 40 } },
    {
      name: 'create_diagram_node',
      args: { diagramId: 'd', ref: 'b', text: 'Payment error', x: 100, y: 200, style: { borderColor: '#333333', fontSize: 18 } },
    },
    { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'c', text: 'Welcome', x: 100, y: 360 } },
    { name: 'create_diagram_node', args: { diagramId: 'd', ref: 'e', text: 'Network error', x: 420, y: 200 } },
    { name: 'create_diagram_connector', args: { diagramId: 'd', ref: 'ab', sourceId: 'a', targetId: 'b' } },
    { name: 'create_diagram_connector', args: { diagramId: 'd', ref: 'bc', sourceId: 'b', targetId: 'c' } },
  ];
  const batch = executeCanvasToolCalls(store, calls);
  expect(batch.ok).toBe(true);
  const id = (index: number) => (batch.results[index] as { result: { id: string } }).result.id;
  store.temporal.getState().clear();
  return { diagramId: id(0), login: id(1), payment: id(2), welcome: id(3), network: id(4), loginToPayment: id(5) };
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
});

describe('#282 adding a step to an existing Diagram', () => {
  it('puts a step inserted after another next to it, without overlapping, and moves nothing the user placed', async () => {
    const flow = userDrawnFlow();
    const before = inside(flow.diagramId);

    await respond('add a "Verify email" step after log in', [
      {
        toolCalls: [
          { name: 'create_diagram_node', args: { diagramId: flow.diagramId, ref: 'v', text: 'Verify email' } },
          { name: 'create_diagram_connector', args: { diagramId: flow.diagramId, sourceId: flow.login, targetId: 'v' } },
          { name: 'create_diagram_connector', args: { diagramId: flow.diagramId, sourceId: 'v', targetId: flow.payment } },
          { name: 'delete_diagram_connector', args: { diagramId: flow.diagramId, id: flow.loginToPayment } },
        ],
      },
    ]);

    const after = inside(flow.diagramId);
    const { 'Verify email': added, ...rest } = after;
    expect(rest).toEqual(before);
    for (const other of Object.values(rest)) expect(overlap(added, other)).toBe(false);
    // Beside "Log in" (the next spot down the flow is taken by "Payment error").
    expect(added.y).toBe(before['Log in'].y);
    expect(added.x).toBeGreaterThanOrEqual(before['Log in'].x + before['Log in'].width);
    expect(added.x).toBeLessThan(before['Network error'].x + 400);
    expect(links(flow.diagramId)).toEqual(['Log in -> Verify email', 'Payment error -> Welcome', 'Verify email -> Payment error']);
  });

  it('puts a step added after the last one below it, following the flow', async () => {
    const flow = userDrawnFlow();
    const before = inside(flow.diagramId);

    await respond('add "Send newsletter" after welcome', [
      {
        toolCalls: [
          { name: 'create_diagram_node', args: { diagramId: flow.diagramId, ref: 'n', text: 'Send newsletter' } },
          { name: 'create_diagram_connector', args: { diagramId: flow.diagramId, sourceId: flow.welcome, targetId: 'n' } },
        ],
      },
    ]);

    const { 'Send newsletter': added, ...rest } = inside(flow.diagramId);
    expect(rest).toEqual(before);
    expect(added.x).toBe(before.Welcome.x);
    expect(added.y).toBeGreaterThanOrEqual(before.Welcome.y + before.Welcome.height);
    expect(added.y).toBeLessThan(before.Welcome.y + before.Welcome.height + 200);
  });

  it('keeps the position the AI gives for a new step', async () => {
    const flow = userDrawnFlow();

    await respond('add a note', [
      {
        toolCalls: [
          { name: 'create_diagram_node', args: { diagramId: flow.diagramId, ref: 'n', text: 'Note', x: 700, y: 40 } },
          { name: 'create_diagram_connector', args: { diagramId: flow.diagramId, sourceId: flow.welcome, targetId: 'n' } },
        ],
      },
    ]);

    expect(inside(flow.diagramId).Note).toMatchObject({ x: 700, y: 40 });
  });
});

describe('#282 changing only what was asked', () => {
  it('recolors the error steps and keeps every other property and every other step as the user left it', async () => {
    const flow = userDrawnFlow();
    const before = inside(flow.diagramId);

    await respond('make all error handling steps red', [
      {
        toolCalls: [flow.payment, flow.network].map((id) => ({
          name: 'update_diagram_node',
          args: { diagramId: flow.diagramId, id, style: { backgroundColor: '#ff0000' } },
        })),
      },
    ]);

    const after = inside(flow.diagramId);
    expect(after['Payment error']).toEqual({
      ...before['Payment error'],
      style: { ...before['Payment error'].style, backgroundColor: '#ff0000' },
    });
    expect(after['Payment error'].style).toMatchObject({ borderColor: '#333333', fontSize: 18 });
    expect(after['Network error']).toEqual({
      ...before['Network error'],
      style: { ...before['Network error'].style, backgroundColor: '#ff0000' },
    });
    expect(after['Log in']).toEqual(before['Log in']);
    expect(after.Welcome).toEqual(before.Welcome);
    expect(links(flow.diagramId)).toEqual(['Log in -> Payment error', 'Payment error -> Welcome']);
  });

  it('renames a step without moving or restyling it, and deletes only the step asked for', async () => {
    const flow = userDrawnFlow();
    const before = inside(flow.diagramId);

    await respond('rename "Log in" to "Sign in" and remove the network error step', [
      {
        toolCalls: [
          { name: 'update_diagram_node', args: { diagramId: flow.diagramId, id: flow.login, text: 'Sign in' } },
          { name: 'delete_diagram_nodes', args: { diagramId: flow.diagramId, ids: [flow.network] } },
        ],
      },
    ]);

    const after = inside(flow.diagramId);
    expect(Object.keys(after).sort()).toEqual(['Payment error', 'Sign in', 'Welcome']);
    expect(after['Sign in']).toEqual({ ...before['Log in'], text: 'Sign in' });
    expect(after['Payment error']).toEqual(before['Payment error']);
    expect(after.Welcome).toEqual(before.Welcome);
  });

  it('changes an object on the Page partially too: a new Style field keeps the user\'s position, size and other Style', async () => {
    const batch = executeCanvasToolCalls(store, [
      { name: 'create_shape', args: { text: 'Idea', x: 500, y: 300, width: 220, height: 90, style: { borderColor: '#123456' } } },
    ]);
    const id = (batch.results[0] as { result: { id: string } }).result.id;
    const before = readCanvas(store, { ids: [id] }).objects[0];

    await respond('make it bold', [{ toolCalls: [{ name: 'update_object', args: { id, style: { fontWeight: 'bold' } } }] }]);

    expect(readCanvas(store, { ids: [id] }).objects[0]).toEqual({ ...before, style: { ...before.style, fontWeight: 'bold' } });
  });
});

describe('#282 changing the layout direction', () => {
  it('re-lays out an existing Diagram left to right when asked, and keeps that direction', async () => {
    const flow = userDrawnFlow();

    await respond('make it left to right', [
      { toolCalls: [{ name: 'auto_layout_diagram', args: { diagramId: flow.diagramId, direction: 'LR' } }] },
    ]);

    const { 'Log in': a, 'Payment error': b, Welcome: c } = inside(flow.diagramId);
    expect(a.x + a.width).toBeLessThanOrEqual(b.x);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x);
    const doc = store.getState().nodes[flow.diagramId].data.diagram;
    expect(doc?.diagramOrientation).toBe('LR');
  });

  it('then adds a new step after the last one to its right, following the new direction', async () => {
    const flow = userDrawnFlow();
    await respond('make it left to right', [
      { toolCalls: [{ name: 'auto_layout_diagram', args: { diagramId: flow.diagramId, direction: 'LR' } }] },
    ]);
    const before = inside(flow.diagramId);

    await respond('add "Send newsletter" after welcome', [
      {
        toolCalls: [
          { name: 'create_diagram_node', args: { diagramId: flow.diagramId, ref: 'n', text: 'Send newsletter' } },
          { name: 'create_diagram_connector', args: { diagramId: flow.diagramId, sourceId: flow.welcome, targetId: 'n' } },
        ],
      },
    ]);

    const { 'Send newsletter': added, ...rest } = inside(flow.diagramId);
    expect(rest).toEqual(before);
    expect(added.y).toBe(before.Welcome.y);
    expect(added.x).toBeGreaterThanOrEqual(before.Welcome.x + before.Welcome.width);
  });
});

describe('#282 locked objects', () => {
  it('leaves a locked step unchanged, changes the rest, and the response names the locked step', async () => {
    const flow = userDrawnFlow();
    executeCanvasToolCalls(store, [{ name: 'update_diagram_node', args: { diagramId: flow.diagramId, id: flow.payment, locked: true } }]);
    const before = inside(flow.diagramId);
    const recolor = (id: string): CanvasToolCall => ({
      name: 'update_diagram_node',
      args: { diagramId: flow.diagramId, id, style: { backgroundColor: '#ff0000' } },
    });

    const { events, added } = await respond('make all error handling steps red', [
      { toolCalls: [recolor(flow.payment), recolor(flow.network)] },
      // Told that the whole batch was undone because of the Lock, the model sends it again without the locked step.
      (request) => {
        const results = request.conversation.at(-1);
        expect(results?.role === 'tool' && JSON.stringify(results.results[0].response)).toMatch(/locked/);
        return { toolCalls: [recolor(flow.network)] };
      },
      { text: '"Payment error" is locked, so I left it unchanged.', toolCalls: [] },
    ]);

    const after = inside(flow.diagramId);
    expect(after['Payment error']).toEqual(before['Payment error']);
    expect(after['Network error'].style?.backgroundColor).toBe('#ff0000');
    const batches = events.flatMap((e) => (e.type === 'toolBatch' ? [{ calls: e.calls, result: e.result, changes: e.changes }] : []));
    expect(lockRefusals(batches)).toEqual([expect.objectContaining({ id: flow.payment, name: 'Payment error' })]);
    expect(added.at(-1)).toMatchObject({ role: 'model', text: expect.stringContaining('Payment error') });
  });

  it('keeps a locked step in place when the Diagram is re-laid out in a new direction, and reports it', async () => {
    const flow = userDrawnFlow();
    executeCanvasToolCalls(store, [{ name: 'update_diagram_node', args: { diagramId: flow.diagramId, id: flow.network, locked: true } }]);
    const before = inside(flow.diagramId);

    const { model } = await respond('make it left to right', [
      { toolCalls: [{ name: 'auto_layout_diagram', args: { diagramId: flow.diagramId, direction: 'LR' } }] },
    ]);

    expect(inside(flow.diagramId)['Network error']).toEqual(before['Network error']);
    const results = model.requests[1].conversation.at(-1);
    expect(results?.role === 'tool' && results.results[0].response).toMatchObject({
      status: 'ok',
      result: { keptInPlace: [expect.objectContaining({ id: flow.network })] },
    });
  });
});

describe('#282 references to earlier turns', () => {
  it('lets the model change "the step you just added" by the id it got back in the previous turn', async () => {
    const flow = userDrawnFlow();
    const first = await respond('add a "Verify email" step after log in', [
      {
        toolCalls: [
          { name: 'create_diagram_node', args: { diagramId: flow.diagramId, ref: 'v', text: 'Verify email' } },
          { name: 'create_diagram_connector', args: { diagramId: flow.diagramId, sourceId: flow.login, targetId: 'v' } },
        ],
      },
    ]);

    await respond(
      'make the step you just added green',
      [
        (request) => {
          // The earlier turn, with the id its call returned, is part of what the model is sent.
          const earlier = request.conversation.find((e) => e.role === 'tool');
          const response = earlier?.role === 'tool' ? (earlier.results[0].response as { result: { id: string } }) : undefined;
          return {
            toolCalls: [
              { name: 'update_diagram_node', args: { diagramId: flow.diagramId, id: response!.result.id, style: { backgroundColor: '#00aa00' } } },
            ],
          };
        },
      ],
      first.added,
    );

    expect(inside(flow.diagramId)['Verify email'].style?.backgroundColor).toBe('#00aa00');
  });
});

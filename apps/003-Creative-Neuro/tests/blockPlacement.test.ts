/**
 * #281 — Several objects one batch creates on the Page without a position form one block: the
 * block gets the Page Auto Layout (only its own objects), then goes as a whole to a free spot in
 * the visible area (beside it, and scrolled to, when it does not fit). One Undo step.
 * Public seams:
 * - `executeCanvasToolCalls(store, calls, { visibleArea })` against the real store.
 * - `createChatSession({ getVisibleArea, revealObjects })` with a fake model.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import type { ChatModel, ChatModelReply } from '../src/ai/chat/index.ts';
import { checkAABBCollision } from '../src/engine/placement/collision.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, type CanvasToolBatchResult, type CanvasToolCall } from '../src/canvasTools/index.ts';

const store = useProjectStore;

type Box = { id: string; x: number; y: number; width: number; height: number };

function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
}

function box(id: string): Box {
  const n = store.getState().nodes[id];
  return { id, x: n.position.x, y: n.position.y, width: n.width ?? 160, height: n.height ?? 60 };
}

function createdIds(batch: CanvasToolBatchResult): string[] {
  expect(batch.ok).toBe(true);
  return batch.results.flatMap((r) => (r.status === 'ok' && r.name !== 'create_connector' ? [r.result.id as string] : []));
}

function addShape(id: string, x: number, y: number, width: number, height: number): Box {
  store.getState().addNode({ id, type: 'shape', position: { x, y }, width, height, data: { label: id } });
  return box(id);
}

const area = { x: 1000, y: 500, width: 1200, height: 900 };

function inside(b: Omit<Box, 'id'>, rect = area) {
  return b.x >= rect.x && b.y >= rect.y && b.x + b.width <= rect.x + rect.width && b.y + b.height <= rect.y + rect.height;
}

function bounds(boxes: Box[]) {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

function expectApart(boxes: Box[]) {
  for (const a of boxes) for (const b of boxes) if (a !== b) expect(checkAABBCollision(a, b, 0), `${a.id} / ${b.id}`).toBe(false);
}

/** A chain A → B → C of Shapes and two Connectors, without positions, in one batch. */
const chain: CanvasToolCall[] = [
  { name: 'create_shape', args: { text: 'A', ref: 'a' } },
  { name: 'create_shape', args: { text: 'B', ref: 'b' } },
  { name: 'create_shape', args: { text: 'C', ref: 'c' } },
  { name: 'create_connector', args: { sourceId: 'a', targetId: 'b' } },
  { name: 'create_connector', args: { sourceId: 'b', targetId: 'c' } },
];

describe('#281 objects one batch creates without a position are placed as one block', () => {
  beforeEach(freshPage);

  it('lays out the block with the Page Auto Layout and puts it inside the visible area', () => {
    const [a, b, c] = createdIds(executeCanvasToolCalls(store, chain, { visibleArea: area })).map(box);
    for (const o of [a, b, c]) expect(inside(o)).toBe(true);
    expectApart([a, b, c]);
    // The Page's default direction is top to bottom: A above B above C, in one column.
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    expect(b.y + b.height).toBeLessThanOrEqual(c.y);
    expect(a.x).toBe(b.x);
    expect(b.x).toBe(c.x);
  });

  it('moves no existing object and keeps the whole block clear of them', () => {
    const existing = [
      addShape('middle', 1500, 800, 300, 200),
      addShape('left', 1000, 500, 250, 900),
    ];
    store.getState().addEdge({ source: 'middle', target: 'left' });
    const ids = createdIds(executeCanvasToolCalls(store, chain, { visibleArea: area }));
    for (const before of existing) expect(box(before.id)).toEqual(before);
    const block = bounds(ids.map(box));
    expect(inside(block)).toBe(true);
    for (const other of existing) expect(checkAABBCollision(block, other, 0)).toBe(false);
  });

  it('puts the block beside a full visible area, in one piece, and reports it so the view can follow', () => {
    const wall = addShape('wall', area.x, area.y, area.width, area.height);
    const batch = executeCanvasToolCalls(store, chain, { visibleArea: area });
    const ids = createdIds(batch);
    const boxes = ids.map(box);
    const block = bounds(boxes);
    expect(checkAABBCollision(block, wall, 0)).toBe(false);
    expectApart(boxes);
    // Laid out together: one column, not scattered around the wall.
    expect(new Set(boxes.map((b) => b.x)).size).toBe(1);
    expect(block.height).toBeLessThan(3 * 60 + 2 * 200);
    expect([...(batch.placedBeside ?? [])].sort()).toEqual([...ids].sort());
  });

  it('is one Undo step: one Undo removes the whole block and leaves the Page as it was', () => {
    const before = addShape('before', 0, 0, 200, 100);
    store.temporal.getState().clear();
    const ids = createdIds(executeCanvasToolCalls(store, chain, { visibleArea: area }));
    expect(store.temporal.getState().pastStates).toHaveLength(1);
    store.temporal.getState().undo();
    const s = store.getState();
    for (const id of ids) expect(s.nodes[id]).toBeUndefined();
    expect(s.pages[s.activePageId].edgeIds).toHaveLength(0);
    expect(box('before')).toEqual(before);
  });

  it('leaves objects with a given position where the model put them, outside the block', () => {
    const ids = createdIds(
      executeCanvasToolCalls(
        store,
        [...chain, { name: 'create_shape', args: { text: 'Pinned', x: -800, y: 40, ref: 'p' } }, { name: 'create_connector', args: { sourceId: 'c', targetId: 'p' } }],
        { visibleArea: area }
      )
    );
    const pinned = box(ids[3]);
    expect([pinned.x, pinned.y]).toEqual([-800, 40]);
    expect(inside(bounds(ids.slice(0, 3).map(box)))).toBe(true);
  });

  it('gathers unconnected new objects into a compact block next to each other', () => {
    const small = { x: 1000, y: 500, width: 900, height: 700 };
    const ids = createdIds(
      executeCanvasToolCalls(
        store,
        [
          { name: 'create_shape', args: { text: 'One' } },
          { name: 'create_shape', args: { text: 'Two' } },
          { name: 'create_text', args: { text: 'Note' } },
          { name: 'create_shape', args: { text: 'Three' } },
        ],
        { visibleArea: small }
      )
    );
    const boxes = ids.map(box);
    expectApart(boxes);
    for (const b of boxes) expect(inside(b, small)).toBe(true);
    // A 2 × 2 grid, not four objects spread over the whole area.
    const block = bounds(boxes);
    expect(block.width).toBeLessThan(small.width / 2);
    expect(block.height).toBeLessThan(small.height / 2);
  });

  it('keeps unconnected objects that each fit in a narrow view where they are, rather than moving them out of view', () => {
    const narrow = { x: 8000, y: 6500, width: 900, height: 600 };
    const batch = executeCanvasToolCalls(
      store,
      [
        { name: 'create_diagram', args: { title: 'Wide', width: 520, height: 340 } },
        { name: 'create_shape', args: { text: 'Box' } },
        { name: 'create_shape', args: { text: 'Another box' } },
      ],
      { visibleArea: narrow }
    );
    const boxes = createdIds(batch).map(box);
    for (const b of boxes) expect(inside(b, narrow)).toBe(true);
    expectApart(boxes);
    expect(batch.placedBeside).toBeUndefined();
  });

  it('leaves the positions to the Page Auto Layout when the Page has Continuous on', () => {
    store.getState().setPageContinuousLayout(true);
    const ids = createdIds(executeCanvasToolCalls(store, chain, { visibleArea: area }));
    const placed = ids.map(box);
    // Exactly where the Page's own Auto Layout puts them: running it again moves nothing.
    store.getState().autoLayoutPage();
    expect(ids.map(box)).toEqual(placed);
  });
});

describe('#281 the chat places what one reply draws on the Page as one block', () => {
  beforeEach(freshPage);
  afterEach(disposeTestChatSessions);

  function scripted(...replies: ChatModelReply[]): ChatModel {
    let calls = 0;
    return { generate: async () => replies[calls++] ?? { text: 'done', toolCalls: [] } };
  }

  function batchIds(session: ReturnType<typeof createTestChatSession>): string[] {
    const answer = session.state.get().messages.at(-1)!;
    if (answer.role !== 'assistant') throw new Error('no answer');
    return createdIds(answer.batches[0].result);
  }

  /** Shapes, a Connector and a Diagram with steps (laid out by the app after the batch), no positions. */
  const drawing: CanvasToolCall[] = [
    ...chain,
    { name: 'create_diagram', args: { title: 'Flow', ref: 'd' } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'Start', ref: 's1' } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'Next', ref: 's2' } },
    { name: 'create_diagram_node', args: { diagramId: 'd', text: 'End', ref: 's3' } },
    { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 's1', targetId: 's2' } },
    { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 's2', targetId: 's3' } },
  ];

  it('lays the new objects out together, inside the view, clear of the user\'s objects, in one Undo step', async () => {
    const mine = addShape('mine', 1500, 800, 300, 200);
    store.temporal.getState().clear();
    const revealed: string[][] = [];
    const session = createTestChatSession({
      store,
      getModel: () => scripted({ toolCalls: drawing }),
      getVisibleArea: () => area,
      revealObjects: (ids) => revealed.push(ids),
    });

    await session.send('draw shapes and a flowchart');

    const s = store.getState();
    const pageObjects = batchIds(session).filter((id) => s.pages[s.activePageId].nodeIds.includes(id) && !s.nodes[id].parentId);
    expect(pageObjects).toHaveLength(4);
    const boxes = pageObjects.map(box);
    for (const b of boxes) expect(inside(b)).toBe(true);
    expectApart([...boxes, mine]);
    expect(box('mine')).toEqual(mine);
    expect(revealed).toEqual([]);
    expect(store.temporal.getState().pastStates).toHaveLength(1);
  });

  /** The id of the Page object labelled `label`. */
  function idOf(label: string): string {
    const s = store.getState();
    const id = s.pages[s.activePageId].nodeIds.find((n) => s.nodes[n].data.label === label);
    if (!id) throw new Error(`no object "${label}"`);
    return id;
  }

  it('lays out what several replies of one response draw without a position as one block', async () => {
    const mine = addShape('mine', 1500, 800, 300, 200);
    store.temporal.getState().clear();
    let calls = 0;
    const model: ChatModel = {
      generate: async () => {
        calls++;
        if (calls === 1) return { toolCalls: chain.slice(0, 2).concat(chain[3]) }; // A → B
        if (calls === 2) {
          return {
            toolCalls: [
              { name: 'create_shape', args: { text: 'C', ref: 'c' } },
              { name: 'create_connector', args: { sourceId: idOf('B'), targetId: 'c' } },
            ],
          };
        }
        return { text: 'done', toolCalls: [] };
      },
    };
    const session = createTestChatSession({ store, getModel: () => model, getVisibleArea: () => area });

    await session.send('draw A to C');

    const [a, b, c] = ['A', 'B', 'C'].map((label) => box(idOf(label)));
    // One column, top to bottom, as if drawn in one batch.
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
    expect(b.y + b.height).toBeLessThanOrEqual(c.y);
    expect(new Set([a.x, b.x, c.x]).size).toBe(1);
    for (const o of [a, b, c]) expect(inside(o)).toBe(true);
    expectApart([a, b, c, mine]);
    expect(box('mine')).toEqual(mine);
    // Still one Undo step per batch: undoing the second takes C away and puts A and B back.
    const afterFirst = store.temporal.getState().pastStates;
    expect(afterFirst).toHaveLength(2);
    store.temporal.getState().undo();
    const s = store.getState();
    expect(s.pages[s.activePageId].nodeIds.some((id) => s.nodes[id]?.data.label === 'C')).toBe(false);
    expect(box(idOf('A')).x).toBe(box(idOf('B')).x);
  });

  it('leaves the block where it is when a later reply places nothing freely', async () => {
    let calls = 0;
    let before: Box[] = [];
    const model: ChatModel = {
      generate: async () => {
        calls++;
        if (calls === 1) return { toolCalls: chain };
        if (calls === 2) {
          before = ['A', 'B', 'C'].map((label) => box(idOf(label)));
          return { toolCalls: [{ name: 'create_shape', args: { text: 'Pinned', x: -900, y: -900 } }] };
        }
        return { text: 'done', toolCalls: [] };
      },
    };
    const session = createTestChatSession({ store, getModel: () => model, getVisibleArea: () => area });

    await session.send('draw, then pin one');

    expect(['A', 'B', 'C'].map((label) => box(idOf(label)))).toEqual(before);
  });

  it('keeps unconnected objects of several replies that each fit in a narrow view where they are', async () => {
    const narrow = { x: 8000, y: 6500, width: 900, height: 600 };
    const revealed: string[][] = [];
    const session = createTestChatSession({
      store,
      getModel: () =>
        scripted(
          {
            toolCalls: [
              { name: 'create_diagram', args: { title: 'Wide', width: 520, height: 340 } },
              { name: 'create_shape', args: { text: 'Box' } },
            ],
          },
          { toolCalls: [{ name: 'create_shape', args: { text: 'Another box' } }] }
        ),
      getVisibleArea: () => narrow,
      revealObjects: (ids) => revealed.push(ids),
    });

    await session.send('draw three things');

    const boxes = ['Wide', 'Box', 'Another box'].map((label) => box(idOf(label)));
    for (const b of boxes) expect(inside(b, narrow)).toBe(true);
    expectApart(boxes);
    expect(revealed).toEqual([]);
  });

  it('scrolls to the block when it goes beside a full view', async () => {
    addShape('wall', area.x, area.y, area.width, area.height);
    const revealed: string[][] = [];
    const session = createTestChatSession({
      store,
      getModel: () => scripted({ toolCalls: chain }),
      getVisibleArea: () => area,
      revealObjects: (ids) => revealed.push(ids),
    });

    await session.send('draw A to C');

    expect(revealed).toHaveLength(1);
    expect([...revealed[0]].sort()).toEqual([...batchIds(session)].sort());
  });
});

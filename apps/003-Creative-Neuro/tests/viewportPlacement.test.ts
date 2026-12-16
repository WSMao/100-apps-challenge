/**
 * #278 — New objects without a position go to a free spot in the visible part of the Page.
 * Public seams:
 * - `findFreeSpot(area, size, obstacles)`: the reusable free-spot search (pure).
 * - `executeCanvasToolCalls(store, calls, { visibleArea })` against the real store.
 * - `createChatSession({ getVisibleArea, revealObjects })` with a fake model: what the chat passes to the tools.
 * - `viewportRevealing(reading, box)`: where the view scrolls to show placed objects (pure).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createTestChatSession, disposeTestChatSessions } from './helpers/chatSessions.ts';
import type { ChatModel, ChatModelReply } from '../src/ai/chat/index.ts';
import { findFreeSpot } from '../src/engine/placement/freeSpot.ts';
import { viewportRevealing } from '../src/components/canvas/visiblePageArea.ts';
import { checkAABBCollision } from '../src/engine/placement/collision.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { executeCanvasToolCalls, type CanvasToolBatchResult } from '../src/canvasTools/index.ts';

const store = useProjectStore;

function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
}

function created(batch: CanvasToolBatchResult, index = 0) {
  const call = batch.results[index];
  if (call.status !== 'ok') throw new Error(`call ${index} failed: ${JSON.stringify(call)}`);
  const node = store.getState().nodes[call.result.id as string];
  return { id: node.id, x: node.position.x, y: node.position.y, width: node.width!, height: node.height! };
}

function addShape(id: string, x: number, y: number, width: number, height: number) {
  store.getState().addNode({ id, type: 'shape', position: { x, y }, width, height, data: { label: id } });
  const n = store.getState().nodes[id];
  return { x: n.position.x, y: n.position.y, width, height };
}

const area = { x: 1000, y: 500, width: 800, height: 600 };

function inside(box: { x: number; y: number; width: number; height: number }, rect = area) {
  return (
    box.x >= rect.x &&
    box.y >= rect.y &&
    box.x + box.width <= rect.x + rect.width &&
    box.y + box.height <= rect.y + rect.height
  );
}

describe('#278 findFreeSpot', () => {
  it('puts an object in the middle of an empty visible area', () => {
    const spot = findFreeSpot(area, { width: 200, height: 100 }, []);
    expect(spot).toEqual({ x: 1300, y: 750, inside: true });
  });

  it('keeps clear of objects already in the visible area and stays inside it', () => {
    const size = { width: 200, height: 100 };
    const obstacles = [
      { x: 1250, y: 700, width: 300, height: 200 }, // covers the middle
      { x: 1000, y: 500, width: 200, height: 600 }, // the whole left strip
    ];
    const spot = findFreeSpot(area, size, obstacles);
    const box = { x: spot.x, y: spot.y, ...size };
    expect(spot.inside).toBe(true);
    expect(inside(box)).toBe(true);
    for (const obstacle of obstacles) expect(checkAABBCollision(box, obstacle)).toBe(false);
  });

  it('goes beside the visible area, as close as it can, when the area has no room', () => {
    const size = { width: 200, height: 100 };
    const full = [{ x: 1000, y: 500, width: 800, height: 600 }];
    const spot = findFreeSpot(area, size, full);
    expect(spot.inside).toBe(false);
    expect(checkAABBCollision({ x: spot.x, y: spot.y, ...size }, full[0])).toBe(false);
    // Nearest free side of a wider-than-tall area: just above or below it, centred.
    expect(spot.x).toBe(1300);
    expect([500 - 24 - 100, 500 + 600 + 24]).toContain(spot.y);
  });

  it('goes beside the visible area when the object is bigger than the area', () => {
    const spot = findFreeSpot(area, { width: 1000, height: 100 }, []);
    expect(spot.inside).toBe(false);
  });
});

describe('#278 canvas tools place new objects in the visible area', () => {
  beforeEach(freshPage);

  it('puts a Shape without a position in a free spot of the visible area', () => {
    const obstacle = addShape('there', 1300, 750, 200, 100); // the middle of the area
    const shape = created(
      executeCanvasToolCalls(store, [{ name: 'create_shape', args: { text: 'New' } }], { visibleArea: area })
    );
    expect(inside(shape)).toBe(true);
    expect(checkAABBCollision(shape, obstacle)).toBe(false);
  });

  const kinds = [
    { name: 'create_diagram', args: {} },
    { name: 'create_mindmap', args: {} },
    { name: 'create_text', args: { text: 'Note' } },
    { name: 'create_image', args: { assetId: 'a1' } },
    { name: 'create_frame', args: { title: 'Group' } },
  ];
  const assets = new Map([['a1', { fileName: 'cat.png', width: 300, height: 200 }]]);

  it.each(kinds)('puts a new object of $name in a free spot of the visible area', ({ name, args }) => {
    const obstacle = addShape('there', 1000, 500, 300, 150); // top-left corner of the area
    const object = created(executeCanvasToolCalls(store, [{ name, args }], { visibleArea: area, assets }));
    expect(object.x).not.toBe(100);
    expect(inside(object)).toBe(true);
    expect(checkAABBCollision(object, obstacle)).toBe(false);
  });

  it('keeps several new objects of one batch apart', () => {
    const big = { x: 1000, y: 500, width: 1600, height: 1200 };
    const batch = executeCanvasToolCalls(
      store,
      [
        { name: 'create_shape', args: { text: 'A' } },
        { name: 'create_shape', args: { text: 'B' } },
        { name: 'create_diagram', args: {} },
      ],
      { visibleArea: big }
    );
    const [a, b, d] = [created(batch, 0), created(batch, 1), created(batch, 2)];
    for (const box of [a, b, d]) expect(inside(box, big)).toBe(true);
    expect(checkAABBCollision(a, b)).toBe(false);
    expect(checkAABBCollision(a, d)).toBe(false);
    expect(checkAABBCollision(b, d)).toBe(false);
  });

  it('uses the position the model gives', () => {
    const shape = created(
      executeCanvasToolCalls(store, [{ name: 'create_shape', args: { x: -500, y: 40 } }], { visibleArea: area })
    );
    expect([shape.x, shape.y]).toEqual([-500, 40]);
  });

  it('keeps a given x and finds a free y along it, clear of other objects', () => {
    // Covers the middle and everything below it: the nearest free spot of the view is to its side.
    const obstacle = addShape('there', 1250, 560, 300, 540);
    const shape = created(
      executeCanvasToolCalls(store, [{ name: 'create_shape', args: { text: 'New', x: 1300 } }], { visibleArea: area })
    );
    expect(shape.x).toBe(1300);
    expect(checkAABBCollision(shape, obstacle)).toBe(false);
  });

  it('keeps a given y and finds a free x along it, inside the view and clear of other objects', () => {
    const obstacle = addShape('there', 1250, 700, 300, 200);
    const shape = created(
      executeCanvasToolCalls(store, [{ name: 'create_shape', args: { text: 'New', y: 760 } }], { visibleArea: area })
    );
    expect(shape.y).toBe(760);
    expect(inside(shape)).toBe(true);
    expect(checkAABBCollision(shape, obstacle)).toBe(false);
  });

  it('keeps a given x even when nothing along it is free', () => {
    addShape('column', 1200, -100000, 400, 200000);
    const shape = created(
      executeCanvasToolCalls(store, [{ name: 'create_shape', args: { text: 'New', x: 1300 } }], { visibleArea: area })
    );
    expect(shape.x).toBe(1300);
  });

  it('without a visible area puts new objects at the fixed spot (100, 100)', () => {
    for (const kind of [{ name: 'create_shape', args: {} }, ...kinds]) {
      const object = created(executeCanvasToolCalls(store, [kind], { assets }));
      expect([kind.name, object.x, object.y]).toEqual([kind.name, 100, 100]);
    }
  });

  it('goes beside a full visible area and reports it so the view can follow', () => {
    const wall = addShape('wall', 1000, 500, 800, 600);
    const batch = executeCanvasToolCalls(store, [{ name: 'create_mindmap', args: {} }], { visibleArea: area });
    const mindMap = created(batch);
    expect(inside(mindMap)).toBe(false);
    expect(checkAABBCollision(mindMap, wall)).toBe(false);
    expect(batch.placedBeside).toEqual([mindMap.id]);
  });

  it('reports nothing to follow when everything fits', () => {
    const batch = executeCanvasToolCalls(store, [{ name: 'create_shape', args: {} }], { visibleArea: area });
    expect(batch.placedBeside).toBeUndefined();
  });
});

describe('#278 the chat tells the canvas tools what the user sees', () => {
  beforeEach(freshPage);
  afterEach(disposeTestChatSessions);

  function scripted(...replies: ChatModelReply[]): ChatModel {
    let calls = 0;
    return { generate: async () => replies[calls++] ?? { text: 'done', toolCalls: [] } };
  }

  function lastCreatedId(session: ReturnType<typeof createTestChatSession>) {
    const answer = session.state.get().messages.at(-1)!;
    const call = answer.role === 'assistant' ? answer.batches[0].result.results[0] : undefined;
    if (call?.status !== 'ok') throw new Error(`no object created: ${JSON.stringify(call)}`);
    return call.result.id as string;
  }

  it('places a new Diagram inside the visible area of the moment', async () => {
    const session = createTestChatSession({
      store,
      getModel: () => scripted({ toolCalls: [{ name: 'create_diagram', args: { title: 'Flow' } }] }),
      getVisibleArea: () => area,
    });

    await session.send('draw a flowchart');

    const node = store.getState().nodes[lastCreatedId(session)];
    expect(inside({ x: node.position.x, y: node.position.y, width: node.width!, height: node.height! })).toBe(true);
  });

  it('scrolls to an object placed beside a full visible area', async () => {
    addShape('wall', 1000, 500, 800, 600);
    const revealed: string[][] = [];
    const session = createTestChatSession({
      store,
      getModel: () => scripted({ toolCalls: [{ name: 'create_shape', args: { text: 'New' } }] }),
      getVisibleArea: () => area,
      revealObjects: (ids) => revealed.push(ids),
    });

    await session.send('add a box');

    expect(revealed).toEqual([[lastCreatedId(session)]]);
  });

  it('scrolls nowhere when the new object fits in view', async () => {
    const revealed: string[][] = [];
    const session = createTestChatSession({
      store,
      getModel: () => scripted({ toolCalls: [{ name: 'create_shape', args: { text: 'New' } }] }),
      getVisibleArea: () => area,
      revealObjects: (ids) => revealed.push(ids),
    });

    await session.send('add a box');

    expect(revealed).toEqual([]);
  });
});

describe('#278 / #281 scrolling to what was placed beside the view', () => {
  // The canvas is 1000 × 800 px on screen, at zoom 0.5, showing the Page from (0, 0) to (2000, 1600).
  const reading = { viewport: { x: 0, y: 0, zoom: 0.5 }, width: 1000, height: 800 };

  it('does not scroll when the whole group is already in view', () => {
    expect(viewportRevealing(reading, { x: 400, y: 400, width: 600, height: 400 })).toEqual(reading.viewport);
  });

  it('scrolls just enough to show the whole group, keeping the zoom', () => {
    // A group of three below-right of the view: 2100..2700 × 1200..1500 on the Page.
    const view = viewportRevealing(reading, { x: 2100, y: 1200, width: 600, height: 300 });
    expect(view.zoom).toBe(0.5);
    const left = 2100 * view.zoom + view.x;
    const right = 2700 * view.zoom + view.x;
    const top = 1200 * view.zoom + view.y;
    const bottom = 1500 * view.zoom + view.y;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(1000);
    expect(bottom).toBeLessThanOrEqual(800);
    // Only as far as needed: the group's right edge lands at the 60 px margin.
    expect(right).toBe(1000 - 60);
  });

  it('shows the start of a group too big for the view at this zoom', () => {
    const view = viewportRevealing(reading, { x: 3000, y: -2000, width: 4000, height: 3000 });
    expect(view.zoom).toBe(0.5);
    expect(3000 * view.zoom + view.x).toBe(60);
    expect(-2000 * view.zoom + view.y).toBe(60);
  });
});

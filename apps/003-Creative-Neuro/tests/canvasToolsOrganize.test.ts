/**
 * #260 — Canvas Tools: organize the Page with Text, Image, Frame and Logical Group (spec #248).
 * Public seam: `executeCanvasToolCalls` (and `readCanvas`) against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  executeCanvasToolCalls,
  loadProjectAssets,
  readCanvas,
  type CanvasToolCall,
  type ExecuteOptions,
} from '../src/canvasTools/index.ts';
import { appAssetSource } from '../src/canvasTools/appAssetSource.ts';
import { CreativeNeuroDB, saveAsset } from '../src/db/index.ts';
import { ENGLISH_DEFAULT_LABELS, provideDefaultLabels } from '../src/engine/defaultLabels.ts';

const store = useProjectStore;

function run(calls: CanvasToolCall[], options?: ExecuteOptions) {
  return executeCanvasToolCalls(store, calls, options);
}

function errorOf(calls: CanvasToolCall[], options?: ExecuteOptions): string {
  const batch = run(calls, options);
  expect(batch.ok).toBe(false);
  const failed = batch.results.find((r) => r.status === 'error');
  if (!failed || failed.status !== 'error') throw new Error(`expected an error, got ${JSON.stringify(batch)}`);
  return failed.error;
}

function idOf(batch: ReturnType<typeof run>, index = 0): string {
  const result = batch.results[index];
  if (result.status !== 'ok') throw new Error(`call ${index} did not succeed: ${JSON.stringify(batch)}`);
  return result.result.id as string;
}

/** Starts every test on a fresh, empty Page with no Undo history. */
function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('Test');
  store.temporal.getState().clear();
}

const node = (id: string) => store.getState().nodes[id];

describe('#260 create_text', () => {
  beforeEach(freshPage);

  it('creates a Text with the same defaults as one placed by hand', () => {
    const restore = provideDefaultLabels(() => ({ ...ENGLISH_DEFAULT_LABELS, textNote: '文字註記' }));
    try {
      const batch = run([{ name: 'create_text', args: {} }]);
      expect(batch.ok).toBe(true);
      const text = node(idOf(batch));
      expect(text).toMatchObject({ type: 'text', position: { x: 100, y: 100 }, width: 160, height: 40 });
      expect(text.data).toMatchObject({ label: '文字註記', backgroundColor: 'transparent', borderColor: 'transparent', color: '#0f172a' });
    } finally {
      restore();
    }
  });

  it('uses the given text, position, size and Style', () => {
    const batch = run([
      { name: 'create_text', args: { text: 'Hello', x: 40, y: 60, width: 300, height: 80, style: { fontSize: 24, textColor: '#b91c1c' } } },
    ]);
    const text = node(idOf(batch));
    expect(text).toMatchObject({ type: 'text', position: { x: 40, y: 60 }, width: 300, height: 80 });
    expect(text.data).toMatchObject({ label: 'Hello', fontSize: 24, color: '#b91c1c', backgroundColor: 'transparent' });
  });
});

describe('#260 create_image', () => {
  beforeEach(freshPage);

  async function assetsWith(...assets: { id: string; projectId?: string; fileName?: string; width?: number; height?: number }[]) {
    const database = new CreativeNeuroDB();
    for (const asset of assets) {
      await saveAsset(
        { mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: 1, projectId: store.getState().project.id, ...asset },
        database
      );
    }
    return loadProjectAssets(store.getState().project.id, appAssetSource(database));
  }

  it('creates an Image of an existing Asset, sized like an imported image', async () => {
    const assets = await assetsWith({ id: 'asset-cat', fileName: 'cat.png', width: 800, height: 400 });

    const batch = run([{ name: 'create_image', args: { assetId: 'asset-cat', x: 20, y: 30 } }], { assets });

    expect(batch.ok).toBe(true);
    const image = node(idOf(batch));
    expect(image).toMatchObject({ type: 'image', position: { x: 20, y: 30 }, width: 360, height: 180 });
    expect(image.data).toMatchObject({
      assetId: 'asset-cat',
      label: 'cat.png',
      fileName: 'cat.png',
      naturalWidth: 800,
      naturalHeight: 400,
      objectFit: 'contain',
    });
  });

  it('uses the given size', async () => {
    const assets = await assetsWith({ id: 'asset-cat', width: 800, height: 400 });
    const batch = run([{ name: 'create_image', args: { assetId: 'asset-cat', width: 100, height: 120 } }], { assets });
    expect(node(idOf(batch))).toMatchObject({ position: { x: 100, y: 100 }, width: 100, height: 120 });
  });

  it('rejects an Asset that does not exist or belongs to another project, creating nothing', async () => {
    const assets = await assetsWith({ id: 'asset-other', projectId: 'another-project' });
    const before = store.getState().nodes;

    expect(errorOf([{ name: 'create_image', args: { assetId: 'asset-missing' } }], { assets })).toMatch(/no image Asset with id "asset-missing"/);
    expect(errorOf([{ name: 'create_image', args: { assetId: 'asset-other' } }], { assets })).toMatch(/no image Asset with id "asset-other"/);
    expect(errorOf([{ name: 'create_image', args: { assetId: 'asset-missing' } }])).toMatch(/no image Asset/);
    expect(store.getState().nodes).toBe(before);
  });
});

function shape(label: string, x: number, y: number, extra: Record<string, unknown> = {}): string {
  return store.getState().addNode({
    type: 'shape',
    position: { x, y },
    width: 100,
    height: 50,
    data: { label, shapeType: 'rounded' },
    ...extra,
  });
}

function frameAt(label: string, x: number, y: number, width = 400, height = 300, extra: Record<string, unknown> = {}): string {
  return store.getState().addNode({ type: 'frame', position: { x, y }, width, height, data: { label }, ...extra });
}

const objectSummary = (id: string) => readCanvas(store).objects.find((o) => o.id === id);

describe('#260 create_frame', () => {
  beforeEach(freshPage);

  it('creates a Frame with the same defaults as one placed by hand, and the given title', () => {
    const batch = run([{ name: 'create_frame', args: { title: 'Ideas', x: 0, y: 0 } }]);
    expect(batch.ok).toBe(true);
    const frame = node(idOf(batch));
    expect(frame).toMatchObject({ type: 'frame', position: { x: 0, y: 0 }, width: 400, height: 300 });
    expect(frame.data).toMatchObject({ label: 'Ideas', title: 'Ideas', borderColor: '#cbd5e1' });
  });

  it('does not take in objects it is drawn over (like a Frame placed by hand)', () => {
    const a = shape('A', 50, 50);
    run([{ name: 'create_frame', args: { x: 0, y: 0 } }]);
    expect(node(a).parentId).toBeUndefined();
  });
});

describe('#260 moving an object with update_object puts it into or out of a Frame like a drag', () => {
  beforeEach(freshPage);

  it('moving an object over a Frame puts it inside, as a drag-in does', () => {
    const frame = frameAt('F', 200, 100);
    const a = shape('A', 0, 0);

    expect(run([{ name: 'update_object', args: { id: a, x: 250, y: 150 } }]).ok).toBe(true);

    expect(node(a).parentId).toBe(frame);
    expect(node(a).position).toEqual({ x: 50, y: 50 });
    expect(node(a).zIndex).toBeGreaterThan(node(frame).zIndex ?? 0);
    expect(objectSummary(a)).toMatchObject({ frameId: frame, x: 250, y: 150 });
  });

  it('moving an object out of its Frame takes it out, as a drag-out does', () => {
    const frame = frameAt('F', 200, 100);
    const a = shape('A', 10, 10, { parentId: frame });

    expect(run([{ name: 'update_object', args: { id: a, x: 700, y: 120 } }]).ok).toBe(true);

    expect(node(a).parentId).toBeUndefined();
    expect(node(a).position).toEqual({ x: 700, y: 120 });
    expect(objectSummary(a)?.frameId).toBeUndefined();
  });

  it('resizing a Frame takes in what it now covers and lets go of what it no longer covers, as a manual resize does', () => {
    const frame = frameAt('F', 0, 0, 400, 300);
    const inside = shape('In', 300, 200, { parentId: frame });
    const outside = shape('Out', 500, 50);

    expect(run([{ name: 'update_object', args: { id: frame, width: 700, height: 200 } }]).ok).toBe(true);

    expect(node(outside).parentId).toBe(frame);
    expect(node(inside).parentId).toBeUndefined();
    expect(node(inside).position).toEqual({ x: 300, y: 200 });
  });

  it('rejects moving an object into a locked Frame', () => {
    const frame = frameAt('Box', 200, 100);
    store.getState().setNodeLocked(frame, true);
    const a = shape('A', 0, 0);

    expect(errorOf([{ name: 'update_object', args: { id: a, x: 250, y: 150 } }])).toMatch(
      new RegExp(`locked Frame "${frame}" \\("Box"\\)`)
    );
    expect(node(a).position).toEqual({ x: 0, y: 0 });
    expect(node(a).parentId).toBeUndefined();
  });
});

describe('#248 review: move_objects puts objects into or out of a Frame like a drag, and a resized Frame captures', () => {
  beforeEach(freshPage);

  it('moving an object over a Frame puts it inside, as a drag-in does', () => {
    const frame = frameAt('F', 200, 100);
    const a = shape('A', 0, 0);

    expect(run([{ name: 'move_objects', args: { objects: [{ id: a, x: 250, y: 150 }] } }]).ok).toBe(true);

    expect(node(a).parentId).toBe(frame);
    expect(node(a).position).toEqual({ x: 50, y: 50 });
  });

  it('moving an object out of its Frame takes it out, as a drag-out does', () => {
    const frame = frameAt('F', 200, 100);
    const b = shape('B', 10, 10, { parentId: frame });

    expect(run([{ name: 'move_objects', args: { objects: [{ id: b, dx: 490, dy: 10 }] } }]).ok).toBe(true);

    expect(node(b).parentId).toBeUndefined();
    expect(node(b).position).toEqual({ x: 700, y: 120 });
  });

  it('rejects moving an object into a locked Frame and moves nothing', () => {
    const frame = frameAt('Box', 200, 100);
    store.getState().setNodeLocked(frame, true);
    const a = shape('A', 0, 0);

    expect(errorOf([{ name: 'move_objects', args: { objects: [{ id: a, x: 250, y: 150 }] } }])).toMatch(
      new RegExp(`locked Frame "${frame}" \\("Box"\\)`)
    );
    expect(node(a).position).toEqual({ x: 0, y: 0 });
    expect(node(a).parentId).toBeUndefined();
  });

  it('resizing a Frame takes in what it now covers and lets go of what it no longer covers', () => {
    const frame = frameAt('F', 0, 0, 400, 300);
    const inside = shape('In', 300, 200, { parentId: frame });
    const outside = shape('Out', 500, 50);

    expect(run([{ name: 'move_objects', args: { objects: [{ id: frame, width: 700, height: 200 }] } }]).ok).toBe(true);

    expect(node(outside).parentId).toBe(frame);
    expect(node(inside).parentId).toBeUndefined();
  });
});

describe('#260 move_to_frame', () => {
  beforeEach(freshPage);

  it('puts objects already over the Frame inside it where they are, as a drag-in does', () => {
    const frame = frameAt('F', 200, 100);
    const a = shape('A', 250, 150);
    const b = shape('B', 0, 0);

    expect(run([{ name: 'move_to_frame', args: { ids: [a], frameId: frame } }]).ok).toBe(true);

    expect(node(a).parentId).toBe(frame);
    expect(node(a).position).toEqual({ x: 50, y: 50 });
    expect(node(a).zIndex).toBeGreaterThan(node(frame).zIndex ?? 0);
    expect(objectSummary(a)).toMatchObject({ frameId: frame, x: 250, y: 150 });
    expect(node(b).parentId).toBeUndefined();
  });

  it('moves objects that are outside the Frame into it, keeping their layout, and grows the Frame when needed', () => {
    const frame = frameAt('F', 0, 0, 400, 300);
    const a = shape('A', 1000, 1000);
    const b = shape('B', 1200, 1000);

    expect(run([{ name: 'move_to_frame', args: { ids: [a, b], frameId: frame } }]).ok).toBe(true);

    const [sa, sb, sf] = [objectSummary(a)!, objectSummary(b)!, objectSummary(frame)!];
    expect(sa.frameId).toBe(frame);
    expect(sb.frameId).toBe(frame);
    expect(sb.x - sa.x).toBe(200);
    expect(sb.y).toBe(sa.y);
    for (const s of [sa, sb]) {
      expect(s.x).toBeGreaterThanOrEqual(sf.x);
      expect(s.y).toBeGreaterThanOrEqual(sf.y);
      expect(s.x + s.width).toBeLessThanOrEqual(sf.x + sf.width);
      expect(s.y + s.height).toBeLessThanOrEqual(sf.y + sf.height);
    }
  });

  it('puts an object into the named Frame even when a nested Frame lies over it', () => {
    const outer = frameAt('Outer', 0, 0, 600, 400);
    const inner = frameAt('Inner', 20, 60, 300, 200);
    expect(node(inner).parentId).toBe(outer);
    const a = shape('A', 50, 100);
    expect(node(a).parentId).toBe(inner);

    expect(run([{ name: 'move_to_frame', args: { ids: [a], frameId: outer } }]).ok).toBe(true);

    expect(node(a).parentId).toBe(outer);
    expect(objectSummary(a)).toMatchObject({ frameId: outer, x: 50, y: 100 });
  });

  it('without a Frame takes objects out onto the Page, beside the Frame they were in', () => {
    const frame = frameAt('F', 200, 100, 400, 300);
    const a = shape('A', 20, 60, { parentId: frame });

    expect(run([{ name: 'move_to_frame', args: { ids: [a] } }]).ok).toBe(true);

    expect(node(a).parentId).toBeUndefined();
    const sa = objectSummary(a)!;
    expect(sa.frameId).toBeUndefined();
    // As after a drag-out, it no longer lies over the Frame.
    expect(sa.x).toBeGreaterThanOrEqual(600);
  });

  it('works with a ref from the same batch, and is one Undo step', () => {
    const a = shape('A', 1000, 1000);
    store.temporal.getState().clear();

    const batch = run([
      { name: 'create_frame', args: { title: 'Box', x: 0, y: 0, ref: 'box' } },
      { name: 'move_to_frame', args: { ids: [a], frameId: 'box' } },
    ]);

    expect(batch.ok).toBe(true);
    expect(node(a).parentId).toBe(idOf(batch));
    expect(store.temporal.getState().pastStates).toHaveLength(1);
    store.getState().undo();
    expect(node(a).parentId).toBeUndefined();
    expect(node(a).position).toEqual({ x: 1000, y: 1000 });
  });

  it('rejects a target that is not a Frame, a folded Frame, or a Frame inside one of the objects', () => {
    const frame = frameAt('F', 0, 0);
    const a = shape('A', 1000, 1000);
    const folded = frameAt('Folded', 2000, 0);
    store.getState().toggleFrameCollapse(folded);
    const inner = frameAt('Inner', 20, 60, 200, 150);
    expect(node(inner).parentId).toBe(frame);

    expect(errorOf([{ name: 'move_to_frame', args: { ids: [a], frameId: 'nope' } }])).toMatch(/no object with id "nope"/);
    expect(errorOf([{ name: 'move_to_frame', args: { ids: [frame], frameId: a } }])).toMatch(/is not a Frame/);
    expect(errorOf([{ name: 'move_to_frame', args: { ids: [a], frameId: folded } }])).toMatch(/folded/);
    expect(errorOf([{ name: 'move_to_frame', args: { ids: [frame], frameId: inner } }])).toMatch(/inside itself/);
    expect(errorOf([{ name: 'move_to_frame', args: { ids: [a] } }])).toMatch(/not inside a Frame/);
  });

  it('rejects a locked object, an object in a locked Frame, and a locked target Frame, changing nothing', () => {
    const target = frameAt('Target', 0, 0);
    const lockedFrame = frameAt('Box', 1000, 0);
    const inLocked = shape('In', 1020, 60, { parentId: lockedFrame });
    store.getState().setNodeLocked(lockedFrame, true);
    const locked = shape('L', 2000, 0);
    store.getState().setNodeLocked(locked, true);
    const free = shape('Free', 3000, 0);
    const before = store.getState().nodes;

    expect(errorOf([{ name: 'move_to_frame', args: { ids: [locked], frameId: target } }])).toMatch(/is locked/);
    expect(errorOf([{ name: 'move_to_frame', args: { ids: [inLocked] } }])).toMatch(/inside the locked Frame/);
    expect(errorOf([{ name: 'move_to_frame', args: { ids: [free], frameId: lockedFrame } }])).toMatch(
      new RegExp(`cannot put "${free}" into the locked Frame "${lockedFrame}" \\("Box"\\)`)
    );
    expect(store.getState().nodes).toBe(before);
  });
});

describe('#260 Logical Group', () => {
  beforeEach(freshPage);

  const groupsInRead = () => readCanvas(store).logicalGroups;

  it('groups objects by id without touching the selection, and the read lists the members', () => {
    const [a, b, c] = [shape('A', 0, 0), shape('B', 200, 0), shape('C', 400, 0)];
    store.getState().setSelectedNodes([c]);

    const batch = run([{ name: 'create_logical_group', args: { ids: [a, b] } }]);

    expect(batch.ok).toBe(true);
    const groupId = idOf(batch);
    expect(node(a).groupId).toBe(groupId);
    expect(node(b).data.groupId).toBe(groupId);
    expect(node(c).groupId).toBeUndefined();
    expect(store.getState().selectedNodeIds).toEqual([c]);
    expect(groupsInRead()).toEqual([{ id: groupId, memberIds: [a, b] }]);
    expect(objectSummary(a)?.logicalGroupId).toBe(groupId);
  });

  it('naming a member of an existing Logical Group takes in its whole group, as selecting it by hand does', () => {
    const [a, b, c] = [shape('A', 0, 0), shape('B', 200, 0), shape('C', 400, 0)];
    const first = idOf(run([{ name: 'create_logical_group', args: { ids: [a, b] } }]));

    const second = idOf(run([{ name: 'create_logical_group', args: { ids: [b, c] } }]));

    expect(second).not.toBe(first);
    expect(groupsInRead()).toEqual([{ id: second, memberIds: [a, b, c] }]);
  });

  it('ungroups a Logical Group: the members stay, the group is gone', () => {
    const [a, b] = [shape('A', 0, 0), shape('B', 200, 0)];
    const groupId = idOf(run([{ name: 'create_logical_group', args: { ids: [a, b] } }]));

    expect(run([{ name: 'ungroup_logical_group', args: { id: groupId } }]).ok).toBe(true);

    expect(groupsInRead()).toEqual([]);
    expect(node(a)).toBeDefined();
    expect(node(a).groupId).toBeUndefined();
    expect(node(b).data.groupId).toBeUndefined();
  });

  it('create_logical_group takes refs from the same batch, which is one Undo step', () => {
    const [a, b] = [shape('A', 0, 0), shape('B', 200, 0)];
    store.temporal.getState().clear();

    const batch = run([
      { name: 'create_text', args: { text: 'Note', ref: 'note' } },
      { name: 'create_logical_group', args: { ids: [a, 'note'], ref: 'g' } },
    ]);

    expect(batch.ok).toBe(true);
    const note = idOf(batch, 0);
    expect(groupsInRead()).toEqual([{ id: idOf(batch, 1), memberIds: [a, note] }]);
    expect(store.temporal.getState().pastStates).toHaveLength(1);
    store.getState().undo();
    expect(groupsInRead()).toEqual([]);
    expect(node(b).groupId).toBeUndefined();
  });

  it('rejects fewer than two objects and ids not on the Page', () => {
    const a = shape('A', 0, 0);
    expect(errorOf([{ name: 'create_logical_group', args: { ids: [a] } }])).toMatch(/at least two objects/);
    expect(errorOf([{ name: 'create_logical_group', args: { ids: [a, a] } }])).toMatch(/at least two objects/);
    expect(errorOf([{ name: 'create_logical_group', args: { ids: [a, 'nope'] } }])).toMatch(/no object with id "nope"/);
  });

  it('ungroup accepts only a Logical Group id: a Frame id is rejected and the Frame survives', () => {
    const frame = frameAt('F', 0, 0);
    const child = shape('C', 20, 60, { parentId: frame });

    expect(errorOf([{ name: 'ungroup_logical_group', args: { id: frame } }])).toMatch(
      new RegExp(`no Logical Group with id "${frame}" on the current Page`)
    );
    expect(node(frame)).toBeDefined();
    expect(node(child).parentId).toBe(frame);
  });

  it('rejects grouping or ungrouping when a member is locked or inside a locked Frame', () => {
    const [a, b, c] = [shape('A', 0, 0), shape('B', 200, 0), shape('C', 400, 0)];
    const groupId = idOf(run([{ name: 'create_logical_group', args: { ids: [a, b] } }]));
    const frame = frameAt('Box', 1000, 0);
    const inFrame = shape('In', 1020, 60, { parentId: frame });
    store.getState().setNodeLocked(frame, true);
    store.getState().setNodeLocked(b, true);
    const before = store.getState().nodes;

    expect(errorOf([{ name: 'create_logical_group', args: { ids: [c, inFrame] } }])).toMatch(/inside the locked Frame/);
    expect(errorOf([{ name: 'create_logical_group', args: { ids: [c, a] } }])).toMatch(new RegExp(`"${b}" \\("B"\\) is locked`));
    expect(errorOf([{ name: 'ungroup_logical_group', args: { id: groupId } }])).toMatch(new RegExp(`"${b}" \\("B"\\) is locked`));
    expect(store.getState().nodes).toBe(before);
  });
});

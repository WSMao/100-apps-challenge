/**
 * #99 Node copy / paste through the real store and the global key handler (domain tests).
 * Only the system clipboard (`navigator.clipboard`) is faked, via the controller's port seam.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { recordPointerPosition } from '../src/components/workspace/nodeClipboardController.ts';
import {
  setClipboardPortForTests,
  whenClipboardIdle,
  type ClipboardPort,
} from '../src/components/workspace/systemClipboard.ts';
import { registerLocalClipboardScope, type LocalClipboardScope } from '../src/utils/localClipboardScope.ts';
import type { NeuroEdge, NeuroNode } from '../src/types/index.ts';
import { registerClipboardSurface } from '../src/utils/clipboardSurfaces.ts';
import { createStandaloneDiagramPayload, createStandaloneMindMapPayload } from '../src/engine/index.ts';
import { resolveDiagramByPath, resolveMindMapByPath } from '../src/engine/index.ts';

const store = () => useProjectStore.getState();

interface FakeClipboard extends ClipboardPort {
  /** Setting plain text models an external app copying: it replaces every other format. */
  text: string;
  custom?: string;
  html?: string;
  writes: number;
  failRead: boolean;
  failWrite: boolean;
}
function fakeClipboard(initial = ''): FakeClipboard {
  let text = initial;
  const c: FakeClipboard = {
    get text() {
      return text;
    },
    set text(v: string) {
      text = v;
      c.custom = undefined;
      c.html = undefined;
    },
    writes: 0,
    failRead: false,
    failWrite: false,
    read: async () => {
      if (c.failRead) throw new Error('NotAllowedError');
      return { text, custom: c.custom, html: c.html };
    },
    write: async (b) => {
      if (c.failWrite) throw new Error('NotAllowedError');
      text = b.text;
      c.custom = b.custom;
      c.html = b.html;
      c.writes += 1;
    },
  };
  return c;
}

const press = (key: string, mods: { shift?: boolean; alt?: boolean } = {}, target: unknown = null) =>
  handleGlobalKeyDown({
    key,
    metaKey: true,
    shiftKey: mods.shift,
    altKey: mods.alt,
    target: target as EventTarget | null,
    preventDefault: () => {},
  });

let clip: FakeClipboard;
let unregister: Array<() => void> = [];

/** A fake canvas surface: 1000x800 at (0,0), world = client - (10, 20). */
function fakeSurface(key: string, offset = { x: 10, y: 20 }) {
  unregister.push(
    registerClipboardSurface(key, {
      element: () =>
        ({ getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 }) }) as unknown as HTMLElement,
      toWorld: (x, y) => ({ x: x - offset.x, y: y - offset.y }),
    })
  );
}

beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
  clip = fakeClipboard();
  setClipboardPortForTests(clip);
  recordPointerPosition(-9999, -9999); // the pointer is module state: start every test away from every surface
});
afterEach(() => {
  setClipboardPortForTests();
  unregister.forEach((fn) => fn());
  unregister = [];
});

function pageNodes() {
  const s = store();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]);
}
function pageEdges() {
  const s = store();
  return s.pages[s.activePageId].edgeIds.map((id) => s.edges[id]);
}

function seedPageObjects() {
  const s = store();
  const a = s.addNode({ type: 'shape', position: { x: 1000, y: 1000 }, width: 100, height: 50, data: { label: 'A' } });
  const b = s.addNode({ type: 'shape', position: { x: 1300, y: 1000 }, width: 100, height: 50, data: { label: 'B' } });
  const c = s.addNode({ type: 'shape', position: { x: 1600, y: 1000 }, width: 100, height: 50, data: { label: 'C' } });
  const e1 = store().addEdge({ source: a, target: b, type: 'smoothstep', data: { arrowEnd: true } });
  const e2 = store().addEdge({ source: b, target: c, type: 'smoothstep', data: { arrowEnd: true } });
  useProjectStore.temporal.getState().clear();
  return { a, b, c, e1, e2 };
}

describe('Page: copy / paste / cut / duplicate', () => {
  it('copies to the system clipboard with the versioned marker, only Connectors with both ends selected', async () => {
    const { a, b } = seedPageObjects();
    store().setSelectedNodes([a, b]);
    expect(press('c')).toBe(true);
    await whenClipboardIdle();
    const payload = JSON.parse(clip.custom!);
    expect(payload.kind).toBe('creative-neuro/nodes');
    expect(payload.version).toBe(1);
    expect(payload.nodes.map((n: { id: string }) => n.id).sort()).toEqual([a, b].sort());
    expect(payload.edges).toHaveLength(1); // a->b only, b->c leaves the selection
  });

  it('paste lands centred on the mouse, selects the new objects and is ONE Undo step', async () => {
    const { a, b } = seedPageObjects();
    fakeSurface('page');
    store().setSelectedNodes([a, b]);
    press('c');
    await whenClipboardIdle();
    store().setSelectedNodes([]);
    const before = { nodes: pageNodes().length, edges: pageEdges().length };

    recordPointerPosition(500, 400); // world (490, 380)
    expect(press('v')).toBe(true);
    await whenClipboardIdle();

    expect(pageNodes().length).toBe(before.nodes + 2);
    expect(pageEdges().length).toBe(before.edges + 1);
    const pasted = store().selectedNodeIds.map((id) => store().nodes[id]);
    expect(pasted).toHaveLength(2);
    const minX = Math.min(...pasted.map((n) => n.position.x));
    const maxX = Math.max(...pasted.map((n) => n.position.x + (n.width ?? 0)));
    const minY = Math.min(...pasted.map((n) => n.position.y));
    const maxY = Math.max(...pasted.map((n) => n.position.y + (n.height ?? 0)));
    expect((minX + maxX) / 2).toBeCloseTo(490);
    expect((minY + maxY) / 2).toBeCloseTo(380);

    store().undo();
    expect(pageNodes().length).toBe(before.nodes);
    expect(pageEdges().length).toBe(before.edges);
    store().redo();
    expect(pageNodes().length).toBe(before.nodes + 2);
  });

  it('pastes at the visible centre when the mouse is not over the canvas', async () => {
    const { a } = seedPageObjects();
    fakeSurface('page');
    store().setSelectedNodes([a]);
    press('c');
    await whenClipboardIdle();
    recordPointerPosition(5000, 5000); // far outside the 1000x800 surface
    press('v');
    await whenClipboardIdle();
    const n = store().nodes[store().selectedNodeIds[0]];
    expect(n.position.x + (n.width ?? 0) / 2).toBeCloseTo(500 - 10);
    expect(n.position.y + (n.height ?? 0) / 2).toBeCloseTo(400 - 20);
  });

  it('copying a Frame includes its descendants; pasting onto an expanded Frame makes the paste its child', async () => {
    const s = store();
    const frame = s.addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300, data: { title: 'F', label: 'F' } });
    const kid = store().addNode({ type: 'shape', parentId: frame, position: { x: 30, y: 60 }, width: 100, height: 50, data: { label: 'Kid' } });
    const solo = store().addNode({ type: 'shape', position: { x: 2000, y: 2000 }, width: 100, height: 50, data: { label: 'Solo' } });
    useProjectStore.temporal.getState().clear();

    store().setSelectedNodes([frame]);
    press('c');
    await whenClipboardIdle();
    expect(JSON.parse(clip.custom!).nodes.map((n: { id: string }) => n.id).sort()).toEqual([frame, kid].sort());

    fakeSurface('page', { x: 0, y: 0 });
    store().setSelectedNodes([solo]);
    press('c');
    await whenClipboardIdle();
    store().setSelectedNodes([]);
    recordPointerPosition(300, 250); // inside the Frame (100..500 x 100..400)
    press('v');
    await whenClipboardIdle();
    const pasted = store().nodes[store().selectedNodeIds[0]];
    expect(pasted.data.label).toBe('Solo');
    expect(pasted.parentId).toBe(frame);
  });

  it('cut copies, deletes the selection with its Frame descendants and restores in ONE Undo', async () => {
    const s = store();
    const frame = s.addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300, data: { title: 'F', label: 'F' } });
    const kid = store().addNode({ type: 'shape', parentId: frame, position: { x: 30, y: 60 }, width: 100, height: 50, data: { label: 'Kid' } });
    useProjectStore.temporal.getState().clear();
    store().setSelectedNodes([frame]);

    expect(press('x')).toBe(true);
    await whenClipboardIdle();
    expect(store().nodes[frame]).toBeUndefined();
    expect(store().nodes[kid]).toBeUndefined();
    expect(JSON.parse(clip.custom!).nodes).toHaveLength(2);

    store().undo();
    expect(store().nodes[frame]).toBeDefined();
    expect(store().nodes[kid]?.parentId).toBe(frame);
  });

  it('duplicate creates a copy beside the original in ONE step and leaves the clipboard untouched', async () => {
    const { a } = seedPageObjects();
    store().setSelectedNodes([a]);
    const before = pageNodes().length;
    expect(press('d')).toBe(true);
    expect(pageNodes().length).toBe(before + 1);
    const dup = store().nodes[store().selectedNodeIds[0]];
    expect(dup.id).not.toBe(a);
    expect(dup.data.label).toBe('A');
    expect(dup.position.x).not.toBe(store().nodes[a].position.x);
    expect(clip.writes).toBe(0);
    store().undo();
    expect(pageNodes().length).toBe(before);
  });

  it('cut keeps the objects and says so when the system clipboard refuses the write', async () => {
    const { a } = seedPageObjects();
    store().setSelectedNodes([a]);
    clip.failWrite = true;
    expect(press('x')).toBe(true);
    await whenClipboardIdle();
    expect(store().nodes[a]).toBeDefined();
    expect(store().toolFeedback?.message).toMatch(/Cut failed/);
    // no stale in-App copy was left behind by the failed cut
    clip.failWrite = false;
    clip.failRead = true;
    const before = pageNodes().length;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(before);
  });

  it('cut only removes the objects after the clipboard write was confirmed', async () => {
    const { a } = seedPageObjects();
    store().setSelectedNodes([a]);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const realWrite = clip.write;
    clip.write = async (b) => {
      await gate;
      await realWrite(b);
    };
    press('x');
    await Promise.resolve();
    expect(store().nodes[a]).toBeDefined(); // write still pending: nothing deleted yet
    release();
    await whenClipboardIdle();
    expect(store().nodes[a]).toBeUndefined();
    store().undo();
    expect(store().nodes[a]).toBeDefined();
  });

  it('a multi-root paste whose point lands on an expanded Frame makes every root its child; one Undo removes all', async () => {
    const s = store();
    const frame = s.addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 900, height: 500, data: { title: 'F', label: 'F' } });
    const a = store().addNode({ type: 'shape', position: { x: 3000, y: 3000 }, width: 100, height: 50, data: { label: 'A' } });
    const b = store().addNode({ type: 'shape', position: { x: 3600, y: 3000 }, width: 100, height: 50, data: { label: 'B' } });
    useProjectStore.temporal.getState().clear();
    fakeSurface('page', { x: 0, y: 0 });
    store().setSelectedNodes([a, b]);
    press('c');
    await whenClipboardIdle();
    store().setSelectedNodes([]);
    recordPointerPosition(500, 300);
    press('v');
    await whenClipboardIdle();
    const pasted = store().selectedNodeIds.map((id) => store().nodes[id]);
    expect(pasted).toHaveLength(2);
    expect(pasted.every((n) => n.parentId === frame)).toBe(true);
    store().undo();
    expect(pageNodes().filter((n) => n.parentId === frame)).toHaveLength(0);
  });

  it('copying a MindMap node announces the Summary / Boundary it leaves behind', async () => {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const path = [mmId];
    const root = resolveMindMapByPath(store().nodes, path)!.doc.mainRootId!;
    const c1 = store().addMindMapChild(path, root, 'C1')!;
    const c2 = store().addMindMapChild(path, root, 'C2')!;
    store().addMindMapBoundary(path, [c1, c2], 'Bd');
    store().setActiveMindMapSelection({ mindmapPath: path, nodeIds: [c1], edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null, editingInitialValue: null });
    press('c');
    await whenClipboardIdle();
    expect(store().toolFeedback?.message).toMatch(/not included: boundary x1/);
  });

  it('duplicating a Frame makes a sibling copy 24px away, never a child of its own original', async () => {
    const s = store();
    const frame = s.addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300, data: { title: 'F', label: 'F' } });
    const kid = store().addNode({ type: 'shape', parentId: frame, position: { x: 30, y: 60 }, width: 100, height: 50, data: { label: 'Kid' } });
    useProjectStore.temporal.getState().clear();
    store().setSelectedNodes([frame]);
    expect(press('d')).toBe(true);
    const copy = store().nodes[store().selectedNodeIds[0]];
    expect(copy.type).toBe('frame');
    expect(copy.parentId).toBeUndefined();
    expect(copy.position).toEqual({ x: 124, y: 124 });
    const copyKid = pageNodes().find((n) => n.parentId === copy.id);
    expect(copyKid?.data.label).toBe('Kid');
    expect(store().nodes[kid].parentId).toBe(frame); // the original is untouched
    store().undo();
    expect(pageNodes().filter((n) => n.type === 'frame')).toHaveLength(1);
  });

  it('duplicating a node inside a Frame keeps the copy in the same Frame', () => {
    const s = store();
    const frame = s.addNode({ type: 'frame', position: { x: 100, y: 100 }, width: 400, height: 300, data: { title: 'F', label: 'F' } });
    const kid = store().addNode({ type: 'shape', parentId: frame, position: { x: 30, y: 60 }, width: 100, height: 50, data: { label: 'Kid' } });
    store().setSelectedNodes([kid]);
    press('d');
    const copy = store().nodes[store().selectedNodeIds[0]];
    expect(copy.id).not.toBe(kid);
    expect(copy.parentId).toBe(frame);
    expect(copy.position).toEqual({ x: 54, y: 84 });
  });

  it('duplicating a Frame nested in another Frame stays a sibling inside the outer Frame', () => {
    const s = store();
    const outer = s.addNode({ type: 'frame', position: { x: 0, y: 0 }, width: 900, height: 700, data: { title: 'O', label: 'O' } });
    const inner = store().addNode({ type: 'frame', parentId: outer, position: { x: 50, y: 50 }, width: 300, height: 200, data: { title: 'I', label: 'I' } });
    store().setSelectedNodes([inner]);
    press('d');
    const copy = store().nodes[store().selectedNodeIds[0]];
    expect(copy.parentId).toBe(outer);
  });

  it('cut in a Reading Diagram / MindMap leaves the system clipboard untouched and says why', async () => {
    const dId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = store().addDiagramInnerNode(dId, { type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'R' } }) as string;
    store().setActiveDiagramSelection({ diagramPath: [dId], nodeIds: [a], edgeIds: [], editingItemId: null, editingInitialValue: null });
    store().setDiagramMode(dId, 'reading');
    store().setActiveDiagramSelection({ diagramPath: [dId], nodeIds: [a], edgeIds: [], editingItemId: null, editingInitialValue: null });
    clip.text = 'untouched';
    // a Reading Diagram has no inner keyboard scope; drive the menu entry point with its own scope
    const { runClipboardAction } = await import('../src/components/workspace/nodeClipboardController.ts');
    await runClipboardAction('cut', { scope: { kind: 'diagram', path: [dId] }, nodeId: a });
    expect(clip.text).toBe('untouched');
    expect(clip.writes).toBe(0);
    expect(store().toolFeedback?.message).toMatch(/read-only/i);
    expect(resolveDiagramByPath(store().nodes, [dId])!.doc.nodes).toHaveLength(1);

    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const root = resolveMindMapByPath(store().nodes, [mmId])!.doc.mainRootId!;
    const c = store().addMindMapChild([mmId], root, 'C')!;
    store().setMindMapMode([mmId], 'reading');
    store().setToolFeedback(null);
    await runClipboardAction('cut', { scope: { kind: 'mindmap', path: [mmId] }, nodeId: c });
    expect(clip.writes).toBe(0);
    expect(store().toolFeedback?.message).toMatch(/read-only/i);
  });

  it('ignores foreign clipboard text and the Page clipboard payload', async () => {
    seedPageObjects();
    const before = pageNodes().length;
    for (const text of ['just some text', JSON.stringify({ kind: 'creative-neuro/page', version: 1, page: {}, nodes: {}, edges: {} })]) {
      clip.text = text;
      press('v');
      await whenClipboardIdle();
    }
    expect(pageNodes().length).toBe(before);
  });

  it('falls back to the in-App copy only when the system clipboard read is refused', async () => {
    const { a } = seedPageObjects();
    store().setSelectedNodes([a]);
    press('c');
    await whenClipboardIdle();
    const before = pageNodes().length;

    clip.failRead = true;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(before + 1);

    // Readable but foreign or empty: the stale in-App copy must NOT be pasted
    clip.failRead = false;
    for (const text of ['something else', '']) {
      clip.text = text;
      press('v');
      await whenClipboardIdle();
      expect(pageNodes().length).toBe(before + 1);
    }
  });

  it('never intercepts while typing: inline editing, a text input, or nothing selected', async () => {
    const { a } = seedPageObjects();
    store().setSelectedNodes([a]);

    store().setEditingNodeId(a);
    for (const k of ['c', 'x', 'v', 'd']) expect(press(k)).toBe(false);
    store().setEditingNodeId(null);

    const prev = (globalThis as { HTMLElement?: unknown }).HTMLElement;
    class FakeEl {
      tagName = 'INPUT';
      isContentEditable = false;
      getAttribute() {
        return null;
      }
      closest() {
        return null;
      }
    }
    (globalThis as { HTMLElement?: unknown }).HTMLElement = FakeEl;
    try {
      for (const k of ['c', 'x', 'v', 'd']) expect(press(k, {}, new FakeEl())).toBe(false);
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = prev;
    }
    expect(clip.writes).toBe(0);
    expect(store().nodes[a]).toBeDefined();

    // Copy / cut / duplicate with an empty selection fall through to the browser
    store().setSelectedNodes([]);
    for (const k of ['c', 'x', 'd']) expect(press(k)).toBe(false);
  });

  it('does not treat shifted or Alt chords as clipboard keys', () => {
    const { a } = seedPageObjects();
    store().setSelectedNodes([a]);
    expect(press('c', { shift: true })).toBe(false);
    expect(press('c', { alt: true })).toBe(false);
  });
});

describe('Diagram scope and Page <-> Diagram', () => {
  function seedDiagram() {
    const s = store();
    const diagramId = s.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const a = store().addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 40, y: 40 }, width: 100, height: 50, data: { label: 'DA' } }) as string;
    const b = store().addDiagramInnerNode(diagramId, { type: 'shape', position: { x: 300, y: 40 }, width: 100, height: 50, data: { label: 'DB' } }) as string;
    store().addDiagramInnerEdge(diagramId, { source: a, target: b, type: 'smoothstep', data: { arrowEnd: true } });
    store().setSelectedNodes([diagramId]);
    useProjectStore.temporal.getState().clear();
    return { diagramId, a, b };
  }
  const select = (diagramId: string, ids: string[]) =>
    store().setActiveDiagramSelection({ diagramPath: [diagramId], nodeIds: ids, edgeIds: [], editingItemId: null, editingInitialValue: null });
  const doc = (id: string) => resolveDiagramByPath(store().nodes, [id])!.doc;

  it('copies and pastes inside a Diagram with fresh ids and fresh Mermaid IDs, as ONE Undo step', async () => {
    const { diagramId, a, b } = seedDiagram();
    fakeSurface('diagram:' + diagramId, { x: 0, y: 0 });
    select(diagramId, [a, b]);
    press('c');
    await whenClipboardIdle();
    const before = doc(diagramId);
    recordPointerPosition(600, 400);
    press('v');
    await whenClipboardIdle();
    const after = doc(diagramId);
    expect(after.nodes.length).toBe(before.nodes.length + 2);
    expect(after.edges.length).toBe(before.edges.length + 1);
    const ids = after.nodes.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    const mermaidIds = after.nodes.map((n) => n.data.mermaidId).filter(Boolean);
    expect(new Set(mermaidIds).size).toBe(mermaidIds.length);
    expect(store().activeDiagramSelection?.nodeIds).toHaveLength(2);

    store().undo();
    expect(doc(diagramId).nodes.length).toBe(before.nodes.length);
  });

  it('cut inside a Diagram removes the objects and restores them in ONE Undo', async () => {
    const { diagramId, a, b } = seedDiagram();
    select(diagramId, [a, b]);
    press('x');
    await whenClipboardIdle();
    expect(doc(diagramId).nodes).toHaveLength(0);
    expect(doc(diagramId).edges).toHaveLength(0);
    store().undo();
    expect(doc(diagramId).nodes).toHaveLength(2);
    expect(doc(diagramId).edges).toHaveLength(1);
  });

  it('Page -> Diagram skips Page-only cards with a visible notice; Diagram -> Page keeps the rest', async () => {
    const { diagramId } = seedDiagram();
    const s = store();
    const sh = s.addNode({ type: 'shape', position: { x: 1000, y: 1000 }, width: 100, height: 50, data: { label: 'PS' } });
    const card = store().addNode({ type: 'pageCard', position: { x: 1200, y: 1000 }, width: 160, height: 80, data: { label: 'Card', targetPageId: store().activePageId } });
    store().setSelectedNodes([sh, card]);
    press('c');
    await whenClipboardIdle();

    fakeSurface('diagram:' + diagramId, { x: 0, y: 0 });
    select(diagramId, [doc(diagramId).nodes[0].id]);
    const before = doc(diagramId).nodes.length;
    press('v');
    await whenClipboardIdle();
    const pasted = doc(diagramId).nodes.slice(before);
    expect(pasted.map((n) => n.type)).toEqual(['shape']);
    expect(store().toolFeedback?.message).toMatch(/pageCard/);

    // Diagram -> Page
    select(diagramId, pasted.map((n) => n.id));
    press('c');
    await whenClipboardIdle();
    store().setActiveDiagramSelection(null);
    store().setSelectedNodes([]);
    const pageBefore = pageNodes().length;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(pageBefore + 1);
    expect(store().nodes[store().selectedNodeIds[0]].data.label).toBe('PS');
  });

  it('works the same inside Diagram Focus (the focused Diagram owns the keyboard)', async () => {
    const { diagramId, a } = seedDiagram();
    store().setFocusedDiagramId(diagramId);
    select(diagramId, [a]);
    fakeSurface('diagram:' + diagramId, { x: 0, y: 0 });
    expect(press('c')).toBe(true);
    await whenClipboardIdle();
    expect(JSON.parse(clip.custom!).nodes[0].data.label).toBe('DA');
    const before = doc(diagramId).nodes.length;
    recordPointerPosition(500, 300);
    expect(press('v')).toBe(true);
    await whenClipboardIdle();
    expect(doc(diagramId).nodes.length).toBe(before + 1);
    // nothing selected inside the focused Diagram: paste still goes to the Diagram, never to the Page
    store().setActiveDiagramSelection(null);
    const pageBefore = pageNodes().length;
    press('v');
    await whenClipboardIdle();
    expect(doc(diagramId).nodes.length).toBe(before + 2);
    expect(pageNodes().length).toBe(pageBefore);
  });

  it('a Reading Diagram refuses paste', async () => {
    const { diagramId, a } = seedDiagram();
    select(diagramId, [a]);
    press('c');
    await whenClipboardIdle();
    store().setDiagramMode(diagramId, 'reading');
    select(diagramId, [a]);
    const before = doc(diagramId).nodes.length;
    press('v');
    await whenClipboardIdle();
    expect(doc(diagramId).nodes.length).toBe(before);
  });
});

describe('MindMap scope and cross-paste', () => {
  function seedMindMap() {
    const s = store();
    const mmId = s.addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const mmPath = [mmId];
    const root = resolveMindMapByPath(store().nodes, mmPath)!.doc.mainRootId!;
    const c1 = store().addMindMapChild(mmPath, root, 'C1')!;
    const g1 = store().addMindMapChild(mmPath, c1, 'G1')!;
    const c2 = store().addMindMapChild(mmPath, root, 'C2')!;
    store().setMindMapAutoLayout(mmPath, false);
    useProjectStore.temporal.getState().clear();
    return { mmId, mmPath, root, c1, g1, c2 };
  }
  const select = (path: string[], ids: string[]) =>
    store().setActiveMindMapSelection({ mindmapPath: path, nodeIds: ids, edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null, editingInitialValue: null });
  const mm = (path: string[]) => resolveMindMapByPath(store().nodes, path)!.doc;

  it('copy always includes all descendants; paste with a selected node makes the copy its child (ONE Undo)', async () => {
    const { mmPath, c1, c2 } = seedMindMap();
    select(mmPath, [c1]);
    press('c');
    await whenClipboardIdle();
    expect(JSON.parse(clip.custom!).nodes).toHaveLength(2); // C1 + G1

    select(mmPath, [c2]);
    const before = mm(mmPath);
    press('v');
    await whenClipboardIdle();
    const after = mm(mmPath);
    expect(after.nodes.length).toBe(before.nodes.length + 2);
    const newRootId = store().activeMindMapSelection!.nodeIds[0];
    expect(after.edges.some((e) => e.source === c2 && e.target === newRootId)).toBe(true);
    expect(after.nodes.find((n) => n.id === newRootId)!.data.label).toBe('C1');

    store().undo();
    expect(mm(mmPath).nodes.length).toBe(before.nodes.length);
  });

  it('with nothing selected inside a focused MindMap the paste is a Floating node at the mouse', async () => {
    const { mmId, mmPath, c1 } = seedMindMap();
    select(mmPath, [c1]);
    press('c');
    await whenClipboardIdle();

    store().setActiveMindMapSelection(null);
    store().setFocusedMindMapId(mmId, mmPath);
    fakeSurface('mindmap:' + mmId, { x: 0, y: 0 });
    recordPointerPosition(700, 500);
    press('v');
    await whenClipboardIdle();
    const sel = store().activeMindMapSelection!;
    const pasted = mm(mmPath).nodes.find((n) => n.id === sel.nodeIds[0])!;
    expect(pasted.data.isFloating).toBe(true);
    expect(mm(mmPath).edges.some((e) => e.target === pasted.id)).toBe(false);
  });

  it('MindMap -> Page turns the tree into directed Connectors; Page -> MindMap skips other types with a notice', async () => {
    const { mmPath, c1 } = seedMindMap();
    select(mmPath, [c1]);
    press('c');
    await whenClipboardIdle();

    store().setActiveMindMapSelection(null);
    store().setSelectedNodes([]);
    const nBefore = pageNodes().length;
    const eBefore = pageEdges().length;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(nBefore + 2);
    expect(pageEdges().length).toBe(eBefore + 1);
    expect(pageEdges().at(-1)!.data?.arrowEnd).toBe(true);

    // Page -> MindMap: a shape and a frame
    const s = store();
    const sh = s.addNode({ type: 'shape', position: { x: 3000, y: 3000 }, width: 100, height: 50, data: { label: 'PS' } });
    const fr = store().addNode({ type: 'frame', position: { x: 3300, y: 3000 }, width: 200, height: 100, data: { label: 'Fr', title: 'Fr' } });
    store().setSelectedNodes([sh, fr]);
    press('c');
    await whenClipboardIdle();
    store().setSelectedNodes([]);
    select(mmPath, [c1]);
    const before = mm(mmPath).nodes.length;
    press('v');
    await whenClipboardIdle();
    expect(mm(mmPath).nodes.length).toBe(before + 1);
    expect(store().toolFeedback?.message).toMatch(/frame/);
  });

  it('does not intercept keys while a MindMap node is being edited inline', () => {
    const { mmPath, c1 } = seedMindMap();
    store().setActiveMindMapSelection({ mindmapPath: mmPath, nodeIds: [c1], edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: c1, editingInitialValue: null });
    for (const k of ['c', 'x', 'v', 'd']) expect(press(k)).toBe(false);
  });
});

describe('Legacy Diagram Focus (focusedNestedDiagramTarget / no resolved document path)', () => {
  function fakeLocal() {
    let nodes: NeuroNode[] = [
      { id: 'l1', type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'L1' } },
      { id: 'l2', type: 'shape', position: { x: 300, y: 10 }, width: 100, height: 50, data: { label: 'L2' } },
    ];
    let edges: NeuroEdge[] = [{ id: 'le', source: 'l1', target: 'l2' }];
    let selected = ['l1'];
    const adapter: LocalClipboardScope = {
      read: () => ({ nodes, edges, selectedIds: selected }),
      insert: (plan) => {
        nodes = [...nodes, ...plan.nodes];
        edges = [...edges, ...plan.edges];
        selected = plan.selectIds;
      },
      remove: (ids) => {
        nodes = nodes.filter((n) => !ids.includes(n.id));
        edges = edges.filter((e) => !ids.includes(e.source) && !ids.includes(e.target));
        selected = [];
      },
    };
    return { adapter, get: () => ({ nodes, edges, selected }), select: (ids: string[]) => (selected = ids) };
  }

  it('copy / paste / cut / duplicate work through the registered adapter, also with a focused nested target', async () => {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const innerDiagram = store().addMindMapInnerNode([mmId], { type: 'diagram', position: { x: 50, y: 50 } })!;
    store().setFocusedNestedDiagramTarget({ mindmapPath: [mmId], nodeId: innerDiagram });
    const local = fakeLocal();
    unregister.push(registerLocalClipboardScope(local.adapter));
    fakeSurface('local', { x: 0, y: 0 });

    expect(press('c')).toBe(true);
    await whenClipboardIdle();
    expect(JSON.parse(clip.custom!).nodes[0].data.label).toBe('L1');

    recordPointerPosition(600, 400);
    expect(press('v')).toBe(true);
    await whenClipboardIdle();
    expect(local.get().nodes).toHaveLength(3);
    const pasted = local.get().nodes[2];
    expect(local.get().selected).toEqual([pasted.id]);
    expect(pasted.position.x + 50).toBeCloseTo(600);

    expect(press('d')).toBe(true);
    expect(local.get().nodes).toHaveLength(4);

    local.select(['l2']);
    expect(press('x')).toBe(true);
    await whenClipboardIdle();
    expect(local.get().nodes.find((n) => n.id === 'l2')).toBeUndefined();
    expect(local.get().edges).toHaveLength(0);
  });

  it('never intercepts text editing in the legacy modal (inline edit target)', () => {
    const local = fakeLocal();
    unregister.push(registerLocalClipboardScope(local.adapter));
    const prev = (globalThis as { HTMLElement?: unknown }).HTMLElement;
    class FakeEl {
      tagName = 'INPUT';
      isContentEditable = false;
      getAttribute() {
        return null;
      }
      closest() {
        return null;
      }
    }
    (globalThis as { HTMLElement?: unknown }).HTMLElement = FakeEl;
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const inner = store().addMindMapInnerNode([mmId], { type: 'diagram', position: { x: 50, y: 50 } })!;
    store().setFocusedNestedDiagramTarget({ mindmapPath: [mmId], nodeId: inner });
    try {
      for (const k of ['c', 'x', 'v', 'd']) expect(press(k, {}, new FakeEl())).toBe(false);
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = prev;
    }
    expect(clip.writes).toBe(0);
  });
});

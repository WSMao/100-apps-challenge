/**
 * #99 follow-up round, through the real store and the global key handler:
 * hover-first paste target, Page Image <-> MindMap, MindMap -> Page layout replication, multi-format copy,
 * and a selected Shape + paste. Only the system clipboard is faked (the controller's port seam).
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
import { registerClipboardSurface } from '../src/utils/clipboardSurfaces.ts';
import {
  createStandaloneDiagramPayload,
  createStandaloneMindMapPayload,
  resolveDiagramByPath,
  resolveMindMapByPath,
} from '../src/engine/index.ts';

const store = () => useProjectStore.getState();

interface FakeClipboard extends ClipboardPort {
  text: string;
  custom?: string;
  html?: string;
}
function fakeClipboard(): FakeClipboard {
  const c: FakeClipboard = {
    text: '',
    read: async () => ({ text: c.text, custom: c.custom, html: c.html }),
    write: async (b) => {
      c.text = b.text;
      c.custom = b.custom;
      c.html = b.html;
    },
  };
  return c;
}

const press = (key: string) =>
  handleGlobalKeyDown({ key, metaKey: true, target: null, preventDefault: () => {} } as never);

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
let clip: FakeClipboard;
let unregister: Array<() => void> = [];

/** A fake canvas surface at `rect`; world = client - rect origin. */
function fakeSurface(key: string, rect: Rect) {
  unregister.push(
    registerClipboardSurface(key, {
      element: () =>
        ({
          getBoundingClientRect: () => ({ ...rect, width: rect.right - rect.left, height: rect.bottom - rect.top }),
        }) as unknown as HTMLElement,
      toWorld: (x, y) => ({ x: x - rect.left, y: y - rect.top }),
    })
  );
}
const PAGE_RECT: Rect = { left: 0, top: 0, right: 1400, bottom: 900 };
const EMBED_RECT: Rect = { left: 100, top: 100, right: 600, bottom: 500 };

beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
  clip = fakeClipboard();
  setClipboardPortForTests(clip);
  recordPointerPosition(-9999, -9999); // the pointer is module state: start every test away from every surface
  fakeSurface('page', PAGE_RECT);
});
afterEach(() => {
  setClipboardPortForTests();
  unregister.forEach((fn) => fn());
  unregister = [];
});

const pageNodes = () => {
  const s = store();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]);
};
const pageEdges = () => {
  const s = store();
  return s.pages[s.activePageId].edgeIds.map((id) => s.edges[id]);
};
const mm = (path: string[]) => resolveMindMapByPath(store().nodes, path)!.doc;
const dg = (path: string[]) => resolveDiagramByPath(store().nodes, path)!.doc;

/** A Page with a Shape that is copied to the clipboard, plus an embedded (non-focused) MindMap. */
function seedEmbeddedMindMap() {
  const shape = store().addNode({ type: 'shape', position: { x: 1000, y: 700 }, width: 100, height: 50, data: { label: 'Copied' } });
  const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
  useProjectStore.temporal.getState().clear();
  return { shape, mmId, mmPath: [mmId] };
}

describe('paste target: the surface under the mouse wins', () => {
  async function copyShape(shape: string) {
    store().setSelectedNodes([shape]);
    press('c');
    await whenClipboardIdle();
  }

  it('hovering an embedded MindMap with nothing selected inside pastes a Floating node there, not on the Page', async () => {
    const { shape, mmId, mmPath } = seedEmbeddedMindMap();
    fakeSurface(`mindmap:${mmId}`, EMBED_RECT);
    await copyShape(shape); // the Page selection stays on the copied Shape
    const pageBefore = pageNodes().length;
    const mmBefore = mm(mmPath).nodes.length;

    recordPointerPosition(300, 300);
    press('v');
    await whenClipboardIdle();

    expect(pageNodes().length).toBe(pageBefore);
    expect(mm(mmPath).nodes.length).toBe(mmBefore + 1);
    const pasted = mm(mmPath).nodes.find((n) => n.id === store().activeMindMapSelection?.nodeIds[0]);
    expect(pasted?.data.label).toBe('Copied');
    expect(pasted?.data.isFloating).toBe(true);
    expect(mm(mmPath).edges.some((e) => e.target === pasted?.id)).toBe(false);
  });

  it('hovering an embedded Diagram pastes into the Diagram', async () => {
    const { shape } = seedEmbeddedMindMap();
    const dId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    fakeSurface(`diagram:${dId}`, EMBED_RECT);
    await copyShape(shape);
    const pageBefore = pageNodes().length;
    const dBefore = dg([dId]).nodes.length;

    recordPointerPosition(300, 300);
    press('v');
    await whenClipboardIdle();

    expect(pageNodes().length).toBe(pageBefore);
    expect(dg([dId]).nodes.length).toBe(dBefore + 1);
  });

  it('a pointer over the bare Page, or over an embedded MindMap in Reading mode, still pastes onto the Page', async () => {
    const { shape, mmId, mmPath } = seedEmbeddedMindMap();
    fakeSurface(`mindmap:${mmId}`, EMBED_RECT);
    await copyShape(shape);
    const pageBefore = pageNodes().length;

    recordPointerPosition(1200, 800); // outside the embedded MindMap
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(pageBefore + 1);

    store().setMindMapMode(mmPath, 'reading');
    recordPointerPosition(300, 300); // over it, but a Reading document cannot receive a paste
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(pageBefore + 2);
    expect(mm(mmPath).nodes.length).toBe(1);
  });

  it('a selected node inside the hovered MindMap becomes the parent of the paste', async () => {
    const { shape, mmId, mmPath } = seedEmbeddedMindMap();
    fakeSurface(`mindmap:${mmId}`, EMBED_RECT);
    await copyShape(shape);
    const root = mm(mmPath).mainRootId!;
    store().setActiveMindMapSelection({ mindmapPath: mmPath, nodeIds: [root], edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null, editingInitialValue: null });

    recordPointerPosition(300, 300);
    press('v');
    await whenClipboardIdle();
    const pastedId = store().activeMindMapSelection!.nodeIds[0];
    expect(mm(mmPath).edges.some((e) => e.source === root && e.target === pastedId)).toBe(true);
  });

  it('a Page selection is still copied while the pointer rests over an embedded MindMap that has no selection', async () => {
    const { shape, mmId } = seedEmbeddedMindMap();
    fakeSurface(`mindmap:${mmId}`, EMBED_RECT);
    store().setSelectedNodes([shape]);
    recordPointerPosition(300, 300);
    expect(press('c')).toBe(true);
    await whenClipboardIdle();
    expect(JSON.parse(clip.custom!).nodes[0].data.label).toBe('Copied');
  });
});

describe('multi-format clipboard', () => {
  it('copy writes readable text in text/plain and the payload in the custom format', async () => {
    const a = store().addNode({ type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'Alpha' } });
    const b = store().addNode({ type: 'shape', position: { x: 200, y: 10 }, width: 100, height: 50, data: { label: 'Beta' } });
    store().setSelectedNodes([a, b]);
    press('c');
    await whenClipboardIdle();
    expect(clip.text.split('\n').sort()).toEqual(['Alpha', 'Beta']);
    expect(JSON.parse(clip.custom!).kind).toBe('creative-neuro/nodes');
  });

  it('a legacy JSON text/plain clipboard from the first release still pastes', async () => {
    const a = store().addNode({ type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'Alpha' } });
    store().setSelectedNodes([a]);
    press('c');
    await whenClipboardIdle();
    clip.text = clip.custom!;
    clip.custom = undefined;
    clip.html = undefined;
    const before = pageNodes().length;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(before + 1);
  });
});

describe('selected Shape + paste', () => {
  it('node payload on the clipboard pastes new nodes and leaves the selected Shape text untouched', async () => {
    const a = store().addNode({ type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'Alpha' } });
    const b = store().addNode({ type: 'shape', position: { x: 400, y: 10 }, width: 100, height: 50, data: { label: 'Beta' } });
    store().setSelectedNodes([a]);
    press('c');
    await whenClipboardIdle();
    store().setSelectedNodes([b]);
    const before = pageNodes().length;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(before + 1);
    expect(store().nodes[b].data.label).toBe('Beta');
    expect(store().nodes[store().selectedNodeIds[0]].data.label).toBe('Alpha');
  });

  it('external plain text with a Shape selected does not touch the node-clipboard handler or the Shape', async () => {
    const a = store().addNode({ type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'Alpha' } });
    store().setSelectedNodes([a]);
    clip.text = 'from another app';
    const before = pageNodes().length;
    press('v');
    await whenClipboardIdle();
    expect(pageNodes().length).toBe(before);
    expect(store().nodes[a].data.label).toBe('Alpha');
  });
});

const selectInMindMap = (path: string[], ids: string[]) =>
  store().setActiveMindMapSelection({ mindmapPath: path, nodeIds: ids, edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null, editingInitialValue: null });

describe('MindMap -> Page replicates the MindMap layout', () => {
  /** root + two children laid out by the MindMap's own Auto Layout in `layout`. */
  function laidOutMindMap(layout: 'left-to-right' | 'right-to-left' | 'top-to-bottom' | 'bottom-to-top') {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const path = [mmId];
    const root = mm(path).mainRootId!;
    const c1 = store().addMindMapChild(path, root, 'C1')!;
    const c2 = store().addMindMapChild(path, root, 'C2')!;
    store().setMindMapNodeLayout(path, root, layout);
    store().setMindMapAutoLayout(path, true);
    useProjectStore.temporal.getState().clear();
    return { path, root, c1, c2 };
  }

  async function copyAllAndPasteOnPage(path: string[], root: string) {
    selectInMindMap(path, [root]);
    press('c');
    await whenClipboardIdle();
    store().setActiveMindMapSelection(null);
    store().setSelectedNodes([]);
    recordPointerPosition(700, 450);
    press('v');
    await whenClipboardIdle();
  }

  it.each([
    ['left-to-right', 'right', 'left'],
    ['right-to-left', 'left', 'right'],
    ['top-to-bottom', 'bottom', 'top'],
    ['bottom-to-top', 'top', 'bottom'],
  ] as const)('%s: Connectors leave the parent on its %s side and enter the child on %s', async (layout, exit, entry) => {
    const { path, root } = laidOutMindMap(layout);
    const edgesBefore = pageEdges().length;
    await copyAllAndPasteOnPage(path, root);
    const edges = pageEdges().slice(edgesBefore);
    expect(edges).toHaveLength(2);
    for (const e of edges) {
      expect(e.sourceHandle).toBe(exit);
      expect(e.targetHandle).toBe(entry);
    }
  });

  it('keeps the laid-out relative positions of the nodes', async () => {
    const { path, root, c1, c2 } = laidOutMindMap('left-to-right');
    const src = mm(path);
    const rel = (id: string) => ({
      x: src.nodes.find((n) => n.id === id)!.position.x - src.nodes.find((n) => n.id === root)!.position.x,
      y: src.nodes.find((n) => n.id === id)!.position.y - src.nodes.find((n) => n.id === root)!.position.y,
    });
    await copyAllAndPasteOnPage(path, root);
    const pasted = store().selectedNodeIds.map((id) => store().nodes[id]);
    expect(pasted).toHaveLength(3); // root + two children, none is Frame-parented
    const byLabel = (label: string) => pasted.find((n) => n.data.label === label)!;
    const pr = byLabel(src.nodes.find((n) => n.id === root)!.data.label);
    for (const [id, label] of [[c1, 'C1'], [c2, 'C2']] as const) {
      const n = byLabel(label);
      expect(n.position.x - pr.position.x).toBeCloseTo(rel(id).x, 5);
      expect(n.position.y - pr.position.y).toBeCloseTo(rel(id).y, 5);
    }
  });

  it('Page -> MindMap Connectors (no handles recorded) still become plain branches', async () => {
    const a = store().addNode({ type: 'shape', position: { x: 100, y: 100 }, width: 100, height: 50, data: { label: 'A' } });
    const b = store().addNode({ type: 'shape', position: { x: 400, y: 100 }, width: 100, height: 50, data: { label: 'B' } });
    store().addEdge({ source: a, target: b, sourceHandle: 'right', targetHandle: 'left', type: 'smoothstep', data: { arrowEnd: true } });
    store().setSelectedNodes([a, b]);
    press('c');
    await whenClipboardIdle();
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    fakeSurface(`mindmap:${mmId}`, EMBED_RECT);
    recordPointerPosition(300, 300);
    press('v');
    await whenClipboardIdle();
    const branch = mm([mmId]).edges.find((e) => e.data?.edgeKind === 'branch' && mm([mmId]).nodes.some((n) => n.id === e.target && n.data.label === 'B'));
    expect(branch).toBeDefined();
    expect(branch!.sourceHandle).toBeUndefined();
  });
});

describe('Image: Page <-> MindMap both ways', () => {
  const addImage = (extra: Record<string, unknown>) =>
    store().addNode({
      type: 'image',
      position: { x: 100, y: 100 },
      width: 240,
      height: 180,
      data: { label: 'pic.png', objectFit: 'contain', ...extra },
    });

  it('a Page Image pasted into a MindMap keeps its asset / url and is not skipped', async () => {
    const withAsset = addImage({ assetId: 'asset-123', fileName: 'pic.png' });
    const withUrl = addImage({ src: 'https://example.com/a.png' });
    store().setSelectedNodes([withAsset, withUrl]);
    press('c');
    await whenClipboardIdle();

    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    fakeSurface(`mindmap:${mmId}`, EMBED_RECT);
    recordPointerPosition(300, 300);
    press('v');
    await whenClipboardIdle();

    const images = mm([mmId]).nodes.filter((n) => n.type === 'image');
    expect(images).toHaveLength(2);
    expect(images.map((n) => n.data.assetId).filter(Boolean)).toEqual(['asset-123']);
    expect(images.map((n) => n.data.src).filter(Boolean)).toEqual(['https://example.com/a.png']);
    expect(store().toolFeedback?.message ?? '').not.toMatch(/image/);
  });

  it('a MindMap Image pasted onto the Page keeps its asset', async () => {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    const path = [mmId];
    const root = mm(path).mainRootId!;
    const imgId = store().addMindMapChild(path, root, 'pic')!;
    store().updateMindMapDocument(path, (doc) => ({
      ...doc,
      nodes: doc.nodes.map((n) => (n.id === imgId ? { ...n, type: 'image', data: { ...n.data, assetId: 'asset-9', fileName: 'pic.png' } } : n)),
    }));
    selectInMindMap(path, [imgId]);
    press('c');
    await whenClipboardIdle();
    store().setActiveMindMapSelection(null);
    store().setSelectedNodes([]);
    recordPointerPosition(700, 450);
    press('v');
    await whenClipboardIdle();
    const pasted = store().nodes[store().selectedNodeIds[0]];
    expect(pasted.type).toBe('image');
    expect(pasted.data.assetId).toBe('asset-9');
  });
});

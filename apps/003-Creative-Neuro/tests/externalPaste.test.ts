/**
 * #100: pasting text / images that came from OUTSIDE the App, through the real store and the global key handler.
 * Only the system clipboard is faked (the controller's port seam). Priority: node payload > image > text.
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
import { buildExternalImageClip, buildExternalTextClip } from '../src/utils/externalPaste.ts';
import {
  createStandaloneDiagramPayload,
  createStandaloneMindMapPayload,
  resolveDiagramByPath,
  resolveMindMapByPath,
} from '../src/engine/index.ts';
import { getAsset, openProjectId } from '../src/db/index.ts';

const store = () => useProjectStore.getState();
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const pngBlob = () => new Blob([Uint8Array.from(Buffer.from(PNG_BASE64, 'base64'))], { type: 'image/png' });

interface FakeClipboard extends ClipboardPort {
  text: string;
  custom?: string;
  html?: string;
  image?: Blob;
}
let clip: FakeClipboard;
let unregister: Array<() => void> = [];
const press = (key: string) =>
  handleGlobalKeyDown({ key, metaKey: true, target: null, preventDefault: () => {} } as never);
const paste = async () => {
  press('v');
  await whenClipboardIdle();
};
function fakeSurface(key: string, rect: { left: number; top: number; right: number; bottom: number }) {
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
const EMBED = { left: 100, top: 100, right: 600, bottom: 500 };

beforeEach(() => {
  store().resetToSeed();
  clip = {
    text: '',
    read: async () => ({ text: clip.text, custom: clip.custom, html: clip.html, image: clip.image }),
    write: async (b) => {
      clip.text = b.text;
      clip.custom = b.custom;
      clip.html = b.html;
    },
  };
  setClipboardPortForTests(clip);
  recordPointerPosition(-9999, -9999);
  fakeSurface('page', { left: 0, top: 0, right: 1400, bottom: 900 });
});
afterEach(() => {
  setClipboardPortForTests();
  unregister.forEach((fn) => fn());
  unregister = [];
});

const pageNodes = () => store().pages[store().activePageId].nodeIds.map((id) => store().nodes[id]);
const mm = (path: string[]) => resolveMindMapByPath(store().nodes, path)!.doc;
const dg = (path: string[]) => resolveDiagramByPath(store().nodes, path)!.doc;

describe('builders', () => {
  it('a short single line becomes a Text node no wider than 320px', () => {
    const c = buildExternalTextClip('hello')!;
    expect(c.nodes).toHaveLength(1);
    expect(c.nodes[0].type).toBe('text');
    expect(c.nodes[0].data.label).toBe('hello');
    expect(c.nodes[0].width!).toBeLessThanOrEqual(320);
  });
  it('multi-line / very long text wraps inside 320px and grows taller; line breaks survive', () => {
    const short = buildExternalTextClip('a\nb\nc')!;
    const long = buildExternalTextClip('x'.repeat(2000))!;
    expect(short.nodes[0].data.label).toBe('a\nb\nc');
    expect(long.nodes[0].width).toBe(320);
    expect(long.nodes[0].height!).toBeGreaterThan(short.nodes[0].height!);
  });
  it('whitespace-only text yields no clip', () => {
    expect(buildExternalTextClip('  \n\t ')).toBeNull();
  });
  it("this App's Page clipboard marker is not external text", () => {
    expect(buildExternalTextClip('{"kind":"creative-neuro/page","version":1}')).toBeNull();
  });
  it('an image is scaled proportionally to at most 400px wide, keeping the original size in the data', () => {
    const big = buildExternalImageClip({ assetId: 'a1', label: 'Pasted image', fileName: 'p.png', naturalWidth: 1600, naturalHeight: 800 });
    expect(big.nodes[0].width).toBe(400);
    expect(big.nodes[0].height).toBe(200);
    expect(big.nodes[0].data.naturalWidth).toBe(1600);
    const small = buildExternalImageClip({ assetId: 'a2', label: 'x', fileName: 'p.png', naturalWidth: 100, naturalHeight: 50 });
    expect(small.nodes[0].width).toBe(100);
  });
});

describe('external text', () => {
  it('pastes a Text node centred on the mouse as ONE undo step', async () => {
    clip.text = 'from another app';
    recordPointerPosition(700, 450);
    const before = pageNodes().length;
    await paste();
    expect(pageNodes().length).toBe(before + 1);
    const n = store().nodes[store().selectedNodeIds[0]];
    expect(n.type).toBe('text');
    expect(n.data.label).toBe('from another app');
    expect(n.position.x + n.width! / 2).toBeCloseTo(700, 0);
    expect(n.position.y + n.height! / 2).toBeCloseTo(450, 0);
    store().undo();
    expect(pageNodes().length).toBe(before);
  });

  it('inside a hovered MindMap it becomes a child of the selected node, or Floating', async () => {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    fakeSurface(`mindmap:${mmId}`, EMBED);
    const root = mm([mmId]).mainRootId!;
    clip.text = 'idea';
    recordPointerPosition(300, 300);
    await paste();
    const floating = mm([mmId]).nodes.find((n) => n.data.label === 'idea')!;
    expect(floating.data.isFloating).toBe(true);

    store().setActiveMindMapSelection({ mindmapPath: [mmId], nodeIds: [root], edgeIds: [], summaryIds: [], boundaryIds: [], editingItemId: null, editingInitialValue: null });
    clip.text = 'child idea';
    await paste();
    const id = store().activeMindMapSelection!.nodeIds[0];
    expect(mm([mmId]).nodes.find((n) => n.id === id)?.data.label).toBe('child idea');
    expect(mm([mmId]).edges.some((e) => e.source === root && e.target === id)).toBe(true);
  });

  it('inside a hovered Diagram it becomes a Diagram node', async () => {
    const dId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    fakeSurface(`diagram:${dId}`, EMBED);
    clip.text = 'note';
    recordPointerPosition(300, 300);
    await paste();
    expect(dg([dId]).nodes.some((n) => n.data.label === 'note')).toBe(true);
  });

  it("landing in an expanded Frame makes it that Frame's child", async () => {
    const f = store().addNode({ type: 'frame', position: { x: 500, y: 300 }, width: 400, height: 300, data: { label: 'F' } });
    clip.text = 'inside';
    recordPointerPosition(700, 450);
    await paste();
    const n = store().nodes[store().selectedNodeIds[0]];
    expect(n.parentId).toBe(f);
  });
});

describe('external image and priority', () => {
  it('pastes an Image node backed by a stored asset, <= 400px wide, as ONE undo step', async () => {
    clip.image = pngBlob();
    recordPointerPosition(700, 450);
    const before = pageNodes().length;
    await paste();
    expect(pageNodes().length).toBe(before + 1);
    const n = store().nodes[store().selectedNodeIds[0]];
    expect(n.type).toBe('image');
    expect(n.width!).toBeLessThanOrEqual(400);
    expect(typeof n.data.assetId).toBe('string');
    expect((await getAsset(n.data.assetId as string, openProjectId()))?.blob.size).toBeGreaterThan(0);
    store().undo();
    expect(pageNodes().length).toBe(before);
  });

  it('an image beats the text that travels with it (copy image from a web page)', async () => {
    clip.image = pngBlob();
    clip.text = 'https://example.com/pic.png';
    await paste();
    expect(store().nodes[store().selectedNodeIds[0]].type).toBe('image');
  });

  it('an image pasted with a Shape selected is still pasted', async () => {
    const a = store().addNode({ type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'Alpha' } });
    store().setSelectedNodes([a]);
    clip.image = pngBlob();
    await paste();
    expect(store().nodes[store().selectedNodeIds[0]].type).toBe('image');
    expect(store().nodes[a].data.label).toBe('Alpha');
  });

  it('an image hovering a MindMap becomes an image node there', async () => {
    const mmId = store().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }));
    fakeSurface(`mindmap:${mmId}`, EMBED);
    clip.image = pngBlob();
    recordPointerPosition(300, 300);
    await paste();
    expect(mm([mmId]).nodes.some((n) => n.type === 'image')).toBe(true);
  });

  it("this App's own node payload beats an image and text", async () => {
    const a = store().addNode({ type: 'shape', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'Alpha' } });
    store().setSelectedNodes([a]);
    press('c');
    await whenClipboardIdle();
    store().setSelectedNodes([]);
    clip.image = pngBlob();
    await paste();
    expect(store().nodes[store().selectedNodeIds[0]].type).toBe('shape');
  });
});

describe('external text replaces the selected Shape / Text (#100 follow-up)', () => {
  const shape = (label: string, x = 10) =>
    store().addNode({ type: 'shape', position: { x, y: 10 }, width: 100, height: 50, data: { label } });
  const textNode = (label: string, x = 300) =>
    store().addNode({ type: 'text', position: { x, y: 10 }, width: 100, height: 40, data: { label } });
  const diagramWith = (labels: string[]) => {
    const dId = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    const ids = labels.map(
      (label, i) =>
        store().addDiagramInnerNode(dId, { type: i % 2 ? 'text' : 'shape', position: { x: 10 + i * 150, y: 10 }, width: 100, height: 50, data: { label } }) as string
    );
    store().setActiveDiagramSelection(null);
    return { dId, ids };
  };
  const selectInDiagram = (dId: string, ids: string[]) =>
    store().setActiveDiagramSelection({ diagramPath: [dId], nodeIds: ids, edgeIds: [], editingItemId: null, editingInitialValue: null });
  const dLabels = (dId: string) => dg([dId]).nodes.map((n) => n.data.label);

  it('Page: a selected Shape gets the text, no node is added, ONE undo restores it', async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    clip.text = 'foreign\nlines';
    const before = pageNodes().length;
    await paste();
    expect(pageNodes().length).toBe(before);
    expect(store().nodes[a].data.label).toBe('foreign\nlines');
    expect(store().selectedNodeIds).toEqual([a]);
    store().undo();
    expect(store().nodes[a].data.label).toBe('Alpha');
    expect(pageNodes().length).toBe(before);
  });

  it('Page: a selected Text node is replaced too', async () => {
    const t = textNode('old');
    store().setSelectedNodes([t]);
    clip.text = 'new';
    await paste();
    expect(store().nodes[t].data.label).toBe('new');
  });

  it('Page: with two Shape / Text selected, the text pastes as a NEW Text node and both stay untouched', async () => {
    const a = shape('Alpha');
    const t = textNode('Beta');
    store().setSelectedNodes([a, t]);
    clip.text = 'foreign';
    const before = pageNodes().length;
    await paste();
    expect(pageNodes().length).toBe(before + 1);
    expect(store().nodes[a].data.label).toBe('Alpha');
    expect(store().nodes[t].data.label).toBe('Beta');
    expect(store().nodes[store().selectedNodeIds[0]].data.label).toBe('foreign');
  });

  it('Page: a selected Image does not hold text, so the text pastes as a new Text node', async () => {
    const i = store().addNode({ type: 'image', position: { x: 10, y: 10 }, width: 100, height: 50, data: { label: 'pic' } });
    store().setSelectedNodes([i]);
    clip.text = 'caption';
    const before = pageNodes().length;
    await paste();
    expect(pageNodes().length).toBe(before + 1);
    expect(store().nodes[i].data.label).toBe('pic');
  });

  it('Page: whitespace-only text leaves the selected Shape untouched', async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    clip.text = '  \n ';
    await paste();
    expect(store().nodes[a].data.label).toBe('Alpha');
  });

  it("Page: this App's own payload still pastes new objects and leaves the selected Shape alone", async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    press('c');
    await whenClipboardIdle();
    const before = pageNodes().length;
    await paste();
    expect(pageNodes().length).toBe(before + 1);
    expect(store().nodes[a].data.label).toBe('Alpha');
  });

  it('Page: never while a node is being edited inline (the native paste owns it)', async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    store().setEditingNodeId(a);
    clip.text = 'foreign';
    const before = pageNodes().length;
    await paste();
    expect(store().nodes[a].data.label).toBe('Alpha');
    expect(pageNodes().length).toBe(before);
  });

  it('Page: never while typing in an input', async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    clip.text = 'foreign';
    const prev = (globalThis as { HTMLElement?: unknown }).HTMLElement;
    class FakeInput {
      tagName = 'INPUT';
      isContentEditable = false;
      getAttribute() {
        return null;
      }
      closest() {
        return null;
      }
    }
    (globalThis as { HTMLElement?: unknown }).HTMLElement = FakeInput;
    try {
      handleGlobalKeyDown({ key: 'v', metaKey: true, target: new FakeInput(), preventDefault: () => {} } as never);
      await whenClipboardIdle();
    } finally {
      (globalThis as { HTMLElement?: unknown }).HTMLElement = prev;
    }
    expect(store().nodes[a].data.label).toBe('Alpha');
  });

  it('Diagram (Editing): a selected Shape gets the text, ONE undo restores it', async () => {
    const { dId, ids } = diagramWith(['DA']);
    fakeSurface(`diagram:${dId}`, EMBED);
    selectInDiagram(dId, ids);
    recordPointerPosition(300, 300);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['foreign']);
    store().undo();
    expect(dLabels(dId)).toEqual(['DA']);
  });

  it('Diagram: a selected Text node is replaced and the node count is unchanged', async () => {
    const { dId, ids } = diagramWith(['DA', 'DT']);
    fakeSurface(`diagram:${dId}`, EMBED);
    selectInDiagram(dId, [ids[1]]);
    recordPointerPosition(300, 300);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['DA', 'foreign']);
  });

  it('Diagram: with two selected, it pastes a new Text node and both stay untouched', async () => {
    const { dId, ids } = diagramWith(['DA', 'DT']);
    fakeSurface(`diagram:${dId}`, EMBED);
    selectInDiagram(dId, ids);
    recordPointerPosition(300, 300);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['DA', 'DT', 'foreign']);
  });

  it('Diagram Focus (modal): a selected Shape gets the text, ONE undo restores it', async () => {
    const { dId, ids } = diagramWith(['DA']);
    store().setFocusedDiagramId(dId);
    selectInDiagram(dId, ids);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['foreign']);
    store().undo();
    expect(dLabels(dId)).toEqual(['DA']);
  });

  it('Diagram Focus: with nothing selected it pastes a new Text node', async () => {
    const { dId } = diagramWith(['DA']);
    store().setFocusedDiagramId(dId);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['DA', 'foreign']);
  });

  it('Diagram: never while a Diagram node is being edited inline', async () => {
    const { dId, ids } = diagramWith(['DA']);
    fakeSurface(`diagram:${dId}`, EMBED);
    store().setActiveDiagramSelection({ diagramPath: [dId], nodeIds: ids, edgeIds: [], editingItemId: ids[0], editingInitialValue: null });
    recordPointerPosition(300, 300);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['DA']);
  });

  it('hovered Diagram without a selection of its own: the Page Shape is untouched, the text becomes a Diagram node', async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    const { dId } = diagramWith(['DA']);
    fakeSurface(`diagram:${dId}`, EMBED);
    recordPointerPosition(300, 300);
    clip.text = 'foreign';
    await paste();
    expect(store().nodes[a].data.label).toBe('Alpha');
    expect(dLabels(dId)).toEqual(['DA', 'foreign']);
  });

  it('hovered Diagram that has its own selected Shape: that Shape is replaced', async () => {
    const a = shape('Alpha');
    store().setSelectedNodes([a]);
    const { dId, ids } = diagramWith(['DA']);
    fakeSurface(`diagram:${dId}`, EMBED);
    selectInDiagram(dId, ids);
    recordPointerPosition(300, 300);
    clip.text = 'foreign';
    await paste();
    expect(dLabels(dId)).toEqual(['foreign']);
    expect(store().nodes[a].data.label).toBe('Alpha');
  });
});

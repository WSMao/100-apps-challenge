/**
 * #176 — Copying one image node puts the image itself on the clipboard (image/png) next to the node
 * payload, so it pastes into other apps; pasting it back here restores the image from the clipboard
 * when its asset no longer exists (e.g. cleaned up in a later session, #128).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { recordPointerPosition } from '../src/components/workspace/nodeClipboardController.ts';
import { setClipboardPortForTests, whenClipboardIdle, type ClipboardPort } from '../src/components/workspace/systemClipboard.ts';
import { registerClipboardSurface } from '../src/utils/clipboardSurfaces.ts';
import { db, deleteAsset, getAsset, saveAsset, openProjectId } from '../src/db/index.ts';

const store = () => useProjectStore.getState();
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface FakeClipboard extends ClipboardPort {
  text: string;
  custom?: string;
  html?: string;
  image?: Blob;
}
let clip: FakeClipboard;
let unregister: () => void = () => {};

const press = async (key: string) => {
  handleGlobalKeyDown({ key, metaKey: true, target: null, preventDefault: () => {} } as never);
  await whenClipboardIdle();
};

async function addImageNode(assetId: string, x = 100): Promise<string> {
  await saveAsset(
    { id: assetId, projectId: store().project.id, mimeType: 'image/png', dataUrl: `data:image/png;base64,${PNG_BASE64}`, createdAt: 1 },
    db
  );
  return store().addNode({ type: 'image', position: { x, y: 100 }, width: 80, height: 60, data: { label: 'Photo', assetId } });
}

const imageNodes = () =>
  store().pages[store().activePageId].nodeIds.map((id) => store().nodes[id]).filter((n) => n.type === 'image');

beforeEach(async () => {
  store().resetToSeed();
  await db.assets.clear();
  clip = {
    text: '',
    read: async () => ({ text: clip.text, custom: clip.custom, html: clip.html, image: clip.image }),
    write: async (b) => {
      clip.text = b.text;
      clip.custom = b.custom;
      clip.html = b.html;
      clip.image = b.image;
    },
  };
  setClipboardPortForTests(clip);
  recordPointerPosition(-9999, -9999);
  unregister = registerClipboardSurface('page', {
    element: () =>
      ({ getBoundingClientRect: () => ({ left: 0, top: 0, right: 1400, bottom: 900, width: 1400, height: 900 }) }) as unknown as HTMLElement,
    toWorld: (x, y) => ({ x, y }),
  });
});

afterEach(() => {
  setClipboardPortForTests();
  unregister();
});

describe('#176 copying an image node', () => {
  it('puts the original image on the clipboard as image/png, next to the node payload', async () => {
    const id = await addImageNode('asset-photo');
    store().setSelectedNodes([id]);
    await press('c');

    expect(clip.custom).toContain('asset-photo');
    expect(clip.image?.type).toBe('image/png');
    expect(Buffer.from(await clip.image!.arrayBuffer()).toString('base64')).toBe(PNG_BASE64);
  });

  it('several nodes carry no single image', async () => {
    const a = await addImageNode('asset-a', 100);
    const b = await addImageNode('asset-b', 300);
    store().setSelectedNodes([a, b]);
    await press('c');

    expect(clip.custom).toBeTruthy();
    expect(clip.image).toBeUndefined();
  });
});

describe('#176 pasting it back', () => {
  it('keeps using the stored image when it still exists', async () => {
    const id = await addImageNode('asset-kept');
    store().setSelectedNodes([id]);
    await press('c');
    await press('v');

    const pasted = imageNodes().filter((n) => n.id !== id);
    expect(pasted).toHaveLength(1);
    expect(pasted[0].data.assetId).toBe('asset-kept');
  });

  it('restores the image from the clipboard when its asset is gone (no broken image)', async () => {
    const id = await addImageNode('asset-gone');
    store().setSelectedNodes([id]);
    await press('c');
    store().deleteNodes([id]);
    await deleteAsset('asset-gone', openProjectId(), db);

    await press('v');

    const pasted = imageNodes().filter((n) => n.id !== id);
    expect(pasted).toHaveLength(1);
    const assetId = pasted[0].data.assetId as string;
    expect(assetId).not.toBe('asset-gone');
    expect(await getAsset(assetId, openProjectId(), db)).toBeDefined();
    expect(pasted[0]).toMatchObject({ width: 80, height: 60, data: { label: 'Photo' } });
  });
});

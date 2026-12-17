/**
 * #289 — Edit an Image with AI (spec #252): the original + an instruction go to the image service, and the
 * result becomes the Image's pending new image. Real store, in-memory IndexedDB, fake image service.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, saveAsset } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { canEditImage, editImage, PAGE_SCOPE, generateImageOntoPage } from '../src/aiImages/index.ts';
import { ImageRefusedError, type GeneratedImage, type ImageEditRequest, type ImageService } from '../src/ai/image/index.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

const WIDE = { mimeType: 'image/png', base64: pngHeaderBase64(1344, 756), width: 1344, height: 756 };
const EDITED = { mimeType: 'image/png', base64: pngHeaderBase64(1344, 756), width: 1344, height: 756 };

function fakeService(...results: (GeneratedImage | Error)[]) {
  const asked: ImageEditRequest[] = [];
  let calls = 0;
  const service: ImageService = {
    async generate() {
      throw new Error('not used');
    },
    async edit(req, { signal } = {}) {
      asked.push(req);
      const result = results[Math.min(calls++, results.length - 1)];
      if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { service, asked };
}

const nodeOf = (id: string) => store.getState().nodes[id];
const undoSteps = () => store.temporal.getState().pastStates.length;

async function generatedImage(): Promise<string> {
  const generate: ImageService = { generate: async () => WIDE, edit: async () => WIDE };
  const outcome = await generateImageOntoPage({ service: generate, store, request: { prompt: 'a fox', aspectRatio: '16:9', style: 'photo' }, database });
  if (outcome.status !== 'added') throw new Error(outcome.status);
  store.temporal.getState().clear();
  return outcome.nodeId;
}

/** An imported Image: an Asset and no `aiImage`. */
async function importedImage(): Promise<{ id: string; assetId: string }> {
  const assetId = 'asset-imported';
  await saveAsset(
    { id: assetId, projectId: store.getState().project.id, mimeType: 'image/png', dataUrl: `data:image/png;base64,${pngHeaderBase64(200, 100)}`, createdAt: 1 },
    database,
  );
  const id = store.getState().addNode({ type: 'image', position: { x: 0, y: 0 }, width: 200, height: 100, data: { label: 'x', assetId } });
  store.temporal.getState().clear();
  return { id, assetId };
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
  database = new CreativeNeuroDB();
});

describe('#289 editing an Image with AI', () => {
  it('asks for a transparent result when the source Image is a transparent AI image', async () => {
    const id = await generatedImage();
    store.setState((s) => {
      s.nodes[id].data.aiImage!.transparent = true;
    });
    const { service, asked } = fakeService(EDITED);

    await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'add a hat', database });

    expect(asked[0].transparent).toBe(true);
  });

  it('sends the original picture and the instruction; the result is a pending image, not a new object', async () => {
    const id = await generatedImage();
    const objects = store.getState().pages[store.getState().activePageId].nodeIds.length;
    const original = structuredClone(nodeOf(id));
    const { service, asked } = fakeService(EDITED);

    const outcome = await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: '  make the background white ', database });

    expect(outcome.status).toBe('pending');
    expect(asked).toHaveLength(1);
    expect(asked[0].instruction).toBe('make the background white');
    expect(asked[0].image).toEqual({ mimeType: 'image/png', base64: WIDE.base64 });
    expect(store.getState().pages[store.getState().activePageId].nodeIds).toHaveLength(objects);
    expect(nodeOf(id).data.assetId).toBe(original.data.assetId);
    expect(nodeOf(id).data.pendingImage?.naturalWidth).toBe(1344);
    expect(undoSteps()).toBe(1);
  });

  it('works for an imported Image, which has no description', async () => {
    const { id, assetId } = await importedImage();
    expect(canEditImage(nodeOf(id))).toBe(true);
    const { service, asked } = fakeService(EDITED);

    const outcome = await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'bluer', database });

    expect(outcome.status).toBe('pending');
    expect(asked[0].image.base64).toBe(pngHeaderBase64(200, 100));
    expect(nodeOf(id).data.assetId).toBe(assetId);
    expect(nodeOf(id).data.pendingImage).toBeTruthy();
  });

  it('refuses a locked Image before calling the service', async () => {
    const id = await generatedImage();
    store.getState().setNodeLocked(id, true);
    const { service, asked } = fakeService(EDITED);
    const outcome = await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'x', database });
    expect(outcome.status).toBe('blocked');
    expect(asked).toEqual([]);
    expect(canEditImage(nodeOf(id))).toBe(true);
  });

  it('refuses an empty instruction and an Image without a stored picture', async () => {
    const id = await generatedImage();
    const { service, asked } = fakeService(EDITED);
    expect((await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: '   ', database })).status).toBe('blocked');
    const bare = store.getState().addNode({ type: 'image', position: { x: 0, y: 0 }, width: 200, height: 100, data: { label: 'x' } });
    expect((await editImage({ service, store, scope: PAGE_SCOPE, nodeId: bare, instruction: 'x', database })).status).toBe('blocked');
    expect(asked).toEqual([]);
  });

  it('a refusal is reported as failed and the Image is unchanged', async () => {
    const id = await generatedImage();
    const before = structuredClone(nodeOf(id));
    const outcome = await editImage({ service: fakeService(new ImageRefusedError('no')).service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'x', database });
    expect(outcome.status).toBe('failed');
    expect(nodeOf(id)).toEqual(before);
    expect(undoSteps()).toBe(0);
  });

  it('cancelling changes nothing', async () => {
    const id = await generatedImage();
    const controller = new AbortController();
    controller.abort();
    const outcome = await editImage({ service: fakeService(EDITED).service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'x', signal: controller.signal, database });
    expect(outcome.status).toBe('cancelled');
    expect(nodeOf(id).data.pendingImage).toBeUndefined();
  });

  it('editing again replaces the pending image, and keeps editing the original', async () => {
    const id = await generatedImage();
    const { service, asked } = fakeService(EDITED);
    await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'a', database });
    await editImage({ service, store, scope: PAGE_SCOPE, nodeId: id, instruction: 'b', database });
    expect(asked.map((a) => a.instruction)).toEqual(['a', 'b']);
    expect(asked[1].image.base64).toBe(WIDE.base64);
  });
});

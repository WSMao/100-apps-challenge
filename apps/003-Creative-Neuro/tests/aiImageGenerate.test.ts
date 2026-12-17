/**
 * #292 — A generated image becomes an `Image` on the current Page (spec #252).
 * Public seams:
 * - `generateImageOntoPage({ service, store, request, placement, signal, database })` with a fake image
 *   service, the real store and an in-memory IndexedDB: what the generate dialog runs.
 * - `exportProjectAsJsonWithAssets`: the generated image is embedded in `.neuro.json` (ADR-0003).
 * - `installAiTestHook(window).setImageService(fake)` / `getImageService()`: the injection E2E uses.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, getAsset, getAssetsForProject, openProjectId } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { generateImageOntoPage } from '../src/aiImages/index.ts';
import { ImageRefusedError, type GeneratedImage, type ImageGenerationRequest, type ImageService } from '../src/ai/image/index.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { getImageService, installAiTestHook } from '../src/ai/aiServices.ts';
import { exportProjectAsJsonWithAssets } from '../src/utils/exportUtils.ts';
import { checkAABBCollision } from '../src/engine/placement/collision.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
  database = new CreativeNeuroDB();
}

/** A fake image service: answers `image` (or fails with `error`), and remembers what it was asked. */
function fakeService(result: GeneratedImage | Error, { onCall }: { onCall?: () => void } = {}) {
  const asked: ImageGenerationRequest[] = [];
  const service: ImageService = {
    async generate(request) {
      asked.push(request);
      onCall?.();
      if (result instanceof Error) throw result;
      return result;
    },
    async edit() {
      throw new Error('not used');
    },
  };
  return { service, asked };
}

const WIDE = { mimeType: 'image/png', base64: pngHeaderBase64(1344, 756), width: 1344, height: 756 };
const request: ImageGenerationRequest = { prompt: 'a red fox in the snow', aspectRatio: '16:9', style: 'photo' };
const area = { x: 1000, y: 500, width: 800, height: 600 };

const pageNodes = () => store.getState().pages[store.getState().activePageId].nodeIds;
const undoSteps = () => store.temporal.getState().pastStates.length;

describe('#292 generating an image onto the Page', () => {
  beforeEach(freshPage);

  it('becomes an Image whose Asset is in the Asset table, sized like an imported image of that shape', async () => {
    const { service, asked } = fakeService(WIDE);

    const outcome = await generateImageOntoPage({ service, store, request, placement: { visibleArea: area }, database });

    expect(asked).toEqual([request]);
    expect(outcome.status).toBe('added');
    if (outcome.status !== 'added') return;
    const node = store.getState().nodes[outcome.nodeId];
    expect(node.type).toBe('image');
    expect(pageNodes()).toContain(outcome.nodeId);
    expect(node.width).toBe(360);
    expect(node.height).toBe(203);
    expect(node.data.naturalWidth).toBe(1344);
    expect(node.data.naturalHeight).toBe(756);

    const asset = await getAsset(node.data.assetId as string, openProjectId(), database);
    expect(asset).toBeDefined();
    expect(asset!.projectId).toBe(store.getState().project.id);
    expect(asset!.mimeType).toBe('image/png');
    expect(asset!.width).toBe(1344);
    expect(asset!.height).toBe(756);
  });

  it('remembers the description and settings on the Image, for regenerating (#288)', async () => {
    const { service } = fakeService(WIDE);

    const outcome = await generateImageOntoPage({
      service,
      store,
      request: { ...request, transparent: true },
      placement: { visibleArea: area },
      database,
    });

    if (outcome.status !== 'added') throw new Error(outcome.status);
    expect(store.getState().nodes[outcome.nodeId].data.aiImage).toEqual({ ...request, transparent: true });
  });

  it('goes to a free spot inside the visible area, clear of objects already there', async () => {
    // Covers the top-left of the area and the spot an image in the middle would take.
    store.getState().addNode({ id: 'corner', type: 'shape', position: { x: 1000, y: 500 }, width: 300, height: 300, data: { label: 'c' } });
    const obstacle = { x: 1000, y: 500, width: 300, height: 300 };
    store.temporal.getState().clear();
    const { service } = fakeService(WIDE);

    const outcome = await generateImageOntoPage({ service, store, request, placement: { visibleArea: area }, database });

    if (outcome.status !== 'added') throw new Error(outcome.status);
    const node = store.getState().nodes[outcome.nodeId];
    const box = { x: node.position.x, y: node.position.y, width: node.width!, height: node.height! };
    expect(box.x).toBeGreaterThanOrEqual(area.x);
    expect(box.y).toBeGreaterThanOrEqual(area.y);
    expect(box.x + box.width).toBeLessThanOrEqual(area.x + area.width);
    expect(box.y + box.height).toBeLessThanOrEqual(area.y + area.height);
    expect(checkAABBCollision(box, obstacle)).toBe(false);
    expect(outcome.placedBeside).toBeUndefined();
  });

  it('with a position, puts its top-left corner there (right-click, #286)', async () => {
    const { service } = fakeService(WIDE);

    const outcome = await generateImageOntoPage({ service, store, request, placement: { position: { x: 420, y: 130 } }, database });

    if (outcome.status !== 'added') throw new Error(outcome.status);
    expect(store.getState().nodes[outcome.nodeId].position).toEqual({ x: 420, y: 130 });
  });

  it('is one Undo step, and Undo takes the Image away', async () => {
    const before = pageNodes().length;
    const { service } = fakeService(WIDE);

    await generateImageOntoPage({ service, store, request, placement: { visibleArea: area }, database });

    expect(pageNodes()).toHaveLength(before + 1);
    expect(undoSteps()).toBe(1);
    store.temporal.getState().undo();
    expect(pageNodes()).toHaveLength(before);
  });

  it.each([
    ['refused by the model', new ImageRefusedError('blocked', 'IMAGE_SAFETY')],
    ['wrong Key', new AiProxyError('invalid-key', 'bad key')],
    ['quota used up', new AiProxyError('quota-exceeded', 'rate limited')],
    ['other failure', new Error('boom')],
  ])('when the service fails (%s), reports the error and leaves the canvas and Asset table unchanged', async (_case, error) => {
    const nodesBefore = store.getState().nodes;
    const { service } = fakeService(error);

    const outcome = await generateImageOntoPage({ service, store, request, placement: { visibleArea: area }, database });

    expect(outcome).toEqual({ status: 'failed', error });
    expect(store.getState().nodes).toBe(nodesBefore);
    expect(undoSteps()).toBe(0);
    expect(await getAssetsForProject(store.getState().project.id, database)).toEqual([]);
  });

  it('cancelled while generating: nothing is added and no Asset is kept', async () => {
    const controller = new AbortController();
    const nodesBefore = store.getState().nodes;
    const { service } = fakeService(WIDE, { onCall: () => controller.abort() });

    const outcome = await generateImageOntoPage({
      service,
      store,
      request,
      placement: { visibleArea: area },
      signal: controller.signal,
      database,
    });

    expect(outcome).toEqual({ status: 'cancelled' });
    expect(store.getState().nodes).toBe(nodesBefore);
    expect(await getAssetsForProject(store.getState().project.id, database)).toEqual([]);
  });

  it('a service that rejects with an AbortError counts as cancelled, not failed', async () => {
    const controller = new AbortController();
    controller.abort();
    const { service } = fakeService(new DOMException('aborted', 'AbortError'));

    const outcome = await generateImageOntoPage({ service, store, request, placement: { visibleArea: area }, signal: controller.signal, database });

    expect(outcome).toEqual({ status: 'cancelled' });
  });

  it('is embedded in the .neuro.json export with its description and settings (ADR-0003)', async () => {
    const { service } = fakeService(WIDE);
    const outcome = await generateImageOntoPage({ service, store, request, placement: { visibleArea: area }, database });
    if (outcome.status !== 'added') throw new Error(outcome.status);
    const assetId = store.getState().nodes[outcome.nodeId].data.assetId as string;

    const exported = JSON.parse(await exportProjectAsJsonWithAssets(store.getState(), database));

    expect(exported.assets[assetId].dataUrl).toBe(`data:image/png;base64,${WIDE.base64}`);
    expect(exported.nodes[outcome.nodeId].data.aiImage).toEqual(request);
  });
});

describe('#292 image service injection', () => {
  it('the test hook replaces the image service, and null goes back to Gemini', () => {
    const target = {} as Window;
    installAiTestHook(target);
    const { service } = fakeService(WIDE);

    target.__CREATIVE_NEURO_AI__!.setImageService(service);
    expect(getImageService()).toBe(service);

    target.__CREATIVE_NEURO_AI__!.setImageService(null);
    expect(getImageService()).not.toBe(service);
    expect(typeof getImageService().generate).toBe('function');
  });
});

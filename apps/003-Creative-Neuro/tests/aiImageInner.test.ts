/**
 * #291 — AI images in Images inside a Diagram and a MindMap (spec #252).
 * Real store, in-memory IndexedDB, fake image service. Regenerate / edit / choose / discard are the
 * #288/#289 actions; here they are driven with the Diagram and MindMap scopes.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, getAsset, openProjectId } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  chooseNewImage,
  editImage,
  generateImageIntoNode,
  regenerateImage,
  type ImageScope,
} from '../src/aiImages/index.ts';
import { createStandaloneMindMapPayload } from '../src/engine/index.ts';
import { exportProjectAsJsonWithAssets } from '../src/utils/exportUtils.ts';
import type { GeneratedImage, ImageGenerationRequest, ImageService } from '../src/ai/image/index.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

const WIDE: GeneratedImage = { mimeType: 'image/png', base64: pngHeaderBase64(1344, 756), width: 1344, height: 756 };
const TALL: GeneratedImage = { mimeType: 'image/png', base64: pngHeaderBase64(756, 1344), width: 756, height: 1344 };
const request: ImageGenerationRequest = { prompt: 'a lighthouse', aspectRatio: '16:9', style: 'photo' };

function fakeService(result: GeneratedImage): ImageService {
  return { generate: async () => result, edit: async () => result };
}

const undoSteps = () => store.temporal.getState().pastStates.length;

interface Setup {
  scope: ImageScope;
  nodeId: string;
  read: () => { width?: number; height?: number; data: Record<string, any>; locked?: boolean };
  lock: () => void;
}

function diagramSetup(): Setup {
  const hostId = store.getState().addNode({ type: 'diagram', position: { x: 0, y: 0 }, width: 600, height: 400, data: { label: 'D' } });
  const nodeId = store.getState().addDiagramInnerNode([hostId], { type: 'image', position: { x: 10, y: 10 }, width: 200, height: 100, data: { label: 'i' } })!;
  return {
    scope: { kind: 'diagram', path: [hostId] },
    nodeId,
    read: () => store.getState().nodes[hostId].data.diagram!.nodes.find((n) => n.id === nodeId)! as never,
    lock: () => store.getState().updateDiagramInnerNode([hostId], nodeId, { locked: true, data: { locked: true } }),
  };
}

function mindmapSetup(): Setup {
  const hostId = store.getState().addNode(createStandaloneMindMapPayload({ x: 0, y: 0 }, false));
  const nodeId = store.getState().addMindMapInnerNode([hostId], { type: 'image', position: { x: 300, y: 40 }, width: 200, height: 100, label: 'i', data: {} })!;
  return {
    scope: { kind: 'mindmap', path: [hostId] },
    nodeId,
    read: () => store.getState().nodes[hostId].data.mindmap!.nodes.find((n) => n.id === nodeId)! as never,
    lock: () => store.getState().updateMindMapInnerNode([hostId], nodeId, { locked: true, data: { locked: true } }),
  };
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
  database = new CreativeNeuroDB();
});

describe.each([
  ['Diagram', diagramSetup],
  ['MindMap', mindmapSetup],
])('#291 an Image inside a %s', (_name, setup) => {
  it('takes a generated image as one Undo step, remembering the settings and following the picture shape', async () => {
    const t = setup();
    store.temporal.getState().clear();

    const outcome = await generateImageIntoNode({ service: fakeService(WIDE), store, scope: t.scope, nodeId: t.nodeId, request, database });

    expect(outcome.status).toBe('added');
    const node = t.read();
    expect(node.data.aiImage).toEqual(request);
    expect(node.data.assetId).toBeTruthy();
    expect(await getAsset(node.data.assetId, openProjectId(), database)).toBeTruthy();
    expect([node.width, node.height]).toEqual([200, 113]);
    expect(undoSteps()).toBe(1);
  });

  it('generating into an Image that already has a picture leaves a pending new image and keeps the picture', async () => {
    const t = setup();
    await generateImageIntoNode({ service: fakeService(WIDE), store, scope: t.scope, nodeId: t.nodeId, request, database });
    const original = t.read().data.assetId;
    store.temporal.getState().clear();

    const outcome = await generateImageIntoNode({ service: fakeService(TALL), store, scope: t.scope, nodeId: t.nodeId, request, database });

    expect(outcome.status).toBe('pending');
    expect(t.read().data.assetId).toBe(original);
    expect(t.read().data.pendingImage).toMatchObject({ naturalWidth: 756, naturalHeight: 1344 });
    expect(undoSteps()).toBe(1);
  });

  it('then regenerates into a pending new image, which can be chosen (Undo step each)', async () => {
    const t = setup();
    await generateImageIntoNode({ service: fakeService(WIDE), store, scope: t.scope, nodeId: t.nodeId, request, database });
    const original = t.read().data.assetId;
    store.temporal.getState().clear();

    const outcome = await regenerateImage({ service: fakeService(TALL), store, scope: t.scope, nodeId: t.nodeId, database });
    expect(outcome.status).toBe('pending');
    expect(t.read().data.assetId).toBe(original);
    expect(t.read().data.pendingImage).toMatchObject({ naturalWidth: 756, naturalHeight: 1344 });
    expect(undoSteps()).toBe(1);

    expect(chooseNewImage(store, t.scope, t.nodeId)).toEqual({ ok: true });
    expect(t.read().data.assetId).not.toBe(original);
    expect(t.read().data.pendingImage).toBeUndefined();
    expect(undoSteps()).toBe(2);
  });

  it('is edited with AI into a pending image, and the pending image is exported with the project', async () => {
    const t = setup();
    await generateImageIntoNode({ service: fakeService(WIDE), store, scope: t.scope, nodeId: t.nodeId, request, database });

    const outcome = await editImage({ service: fakeService(TALL), store, scope: t.scope, nodeId: t.nodeId, instruction: 'add a boat', database });
    expect(outcome.status).toBe('pending');
    const pendingId = t.read().data.pendingImage.assetId as string;

    const exported = await exportProjectAsJsonWithAssets(store.getState(), database);
    expect(JSON.stringify(exported)).toContain(pendingId);
  });

  it('refuses a locked Image and calls nothing', async () => {
    const t = setup();
    t.lock();
    store.temporal.getState().clear();
    let calls = 0;
    const service: ImageService = { generate: async () => (calls++, WIDE), edit: async () => (calls++, WIDE) };

    expect((await generateImageIntoNode({ service, store, scope: t.scope, nodeId: t.nodeId, request, database })).status).toBe('blocked');
    expect((await editImage({ service, store, scope: t.scope, nodeId: t.nodeId, instruction: 'x', database })).status).toBe('blocked');
    expect(calls).toBe(0);
    expect(undoSteps()).toBe(0);
  });

  it('a cancelled generation changes nothing', async () => {
    const t = setup();
    store.temporal.getState().clear();
    const controller = new AbortController();
    const service: ImageService = {
      generate: async () => {
        controller.abort();
        return WIDE;
      },
      edit: async () => WIDE,
    };
    const outcome = await generateImageIntoNode({ service, store, scope: t.scope, nodeId: t.nodeId, request, signal: controller.signal, database });
    expect(outcome.status).toBe('cancelled');
    expect(t.read().data.assetId).toBeUndefined();
    expect(undoSteps()).toBe(0);
  });
});

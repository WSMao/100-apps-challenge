/**
 * #288 — Regenerating an AI image gives the Image a "pending new image" (spec #252).
 * Public seams: `regenerateImage`, `setPendingImage` / `chooseNewImage` / `discardPendingImage`, the
 * job registry, and the pending Asset being project data (export, duplicate, sweep, clipboard helpers).
 * Real store, in-memory IndexedDB, fake image service.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, getAsset, getAssetsForProject, repositoryFor, openProjectId } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  canRegenerateImage,
  cancelImageJob,
  chooseNewImage,
  discardPendingImage,
  generateImageOntoPage,
  getImageJob,
  imageScopeKey,
  regenerateImage,
  setPendingImage,
  startImageJob,
  PAGE_SCOPE,
} from '../src/aiImages/index.ts';
import { ImageRefusedError, type GeneratedImage, type ImageGenerationRequest, type ImageService } from '../src/ai/image/index.ts';
import { exportProjectAsJsonWithAssets } from '../src/utils/exportUtils.ts';
import { collectAssetIdsFromNode, remapNodeAssetIds } from '../src/utils/pageClipboard.ts';
import { buildCanvasClip } from '../src/utils/nodeClipboard.ts';
import { flushAutoSave } from '../src/db/index.ts';
import { duplicateProject } from '../src/workspace/duplicateProject.ts';
import { sweepUnreferencedAssets } from '../src/workspace/assetCleanup.ts';
import type { NeuroNode } from '../src/types/index.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

const WIDE = { mimeType: 'image/png', base64: pngHeaderBase64(1344, 756), width: 1344, height: 756 };
const TALL = { mimeType: 'image/png', base64: pngHeaderBase64(756, 1344), width: 756, height: 1344 };
const request: ImageGenerationRequest = { prompt: 'a red fox in the snow', aspectRatio: '16:9', style: 'photo' };

/** A fake service answering each `generate` with the next of `results`; remembers the requests. */
function fakeService(...results: (GeneratedImage | Error)[]) {
  const asked: ImageGenerationRequest[] = [];
  let calls = 0;
  const service: ImageService = {
    async generate(req, { signal } = {}) {
      asked.push(req);
      const result = results[Math.min(calls++, results.length - 1)];
      if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
      if (result instanceof Error) throw result;
      return result;
    },
    async edit() {
      throw new Error('not used');
    },
  };
  return { service, asked };
}

const pageNodes = () => store.getState().pages[store.getState().activePageId].nodeIds;
const undoSteps = () => store.temporal.getState().pastStates.length;
const nodeOf = (id: string) => store.getState().nodes[id];

/** An AI-generated Image on the Page (its undo history cleared). */
async function aiImage(): Promise<string> {
  const outcome = await generateImageOntoPage({ service: fakeService(WIDE).service, store, request, database });
  if (outcome.status !== 'added') throw new Error(outcome.status);
  store.temporal.getState().clear();
  return outcome.nodeId;
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
  database = new CreativeNeuroDB();
});

describe('#288 regenerating an Image', () => {
  it('asks again with the remembered description and settings; the result is a pending image, not a new object', async () => {
    const id = await aiImage();
    const original = structuredClone(nodeOf(id));
    const objects = pageNodes().length;
    const { service, asked } = fakeService(TALL);

    const outcome = await regenerateImage({ service, store, scope: PAGE_SCOPE, nodeId: id, database });

    expect(asked).toEqual([request]);
    expect(outcome.status).toBe('pending');
    if (outcome.status !== 'pending') return;
    expect(pageNodes()).toHaveLength(objects);
    const node = nodeOf(id);
    expect(node.data.assetId).toBe(original.data.assetId);
    expect([node.position, node.width, node.height]).toEqual([original.position, original.width, original.height]);
    expect(node.data.pendingImage).toMatchObject({ assetId: outcome.assetId, naturalWidth: 756, naturalHeight: 1344 });
    const asset = await getAsset(outcome.assetId, openProjectId(), database);
    expect(asset?.projectId).toBe(store.getState().project.id);
  });

  it('is one Undo step, and Undo takes the pending image away', async () => {
    const id = await aiImage();
    await regenerateImage({ service: fakeService(TALL).service, store, scope: PAGE_SCOPE, nodeId: id, database });

    expect(undoSteps()).toBe(1);
    store.temporal.getState().undo();
    expect(nodeOf(id).data.pendingImage).toBeUndefined();
  });

  it('is not offered for an Image without a description (an imported one)', async () => {
    const id = store.getState().addNode({ type: 'image', position: { x: 0, y: 0 }, width: 200, height: 100, data: { label: 'x', assetId: 'a' } });
    expect(canRegenerateImage(nodeOf(id))).toBe(false);
    const { service, asked } = fakeService(WIDE);

    const outcome = await regenerateImage({ service, store, scope: PAGE_SCOPE, nodeId: id, database });

    expect(outcome.status).toBe('blocked');
    expect(asked).toEqual([]);
  });

  it('refuses a locked Image before calling the service', async () => {
    const id = await aiImage();
    store.getState().setNodeLocked(id, true);
    const { service, asked } = fakeService(WIDE);

    const outcome = await regenerateImage({ service, store, scope: PAGE_SCOPE, nodeId: id, database });

    expect(outcome.status).toBe('blocked');
    expect(asked).toEqual([]);
  });

  it('refuses when the Image was locked while generating, and keeps no Asset', async () => {
    const id = await aiImage();
    const before = (await getAssetsForProject(store.getState().project.id, database)).length;
    const service: ImageService = {
      async generate() {
        store.getState().setNodeLocked(id, true);
        return WIDE;
      },
      async edit() {
        throw new Error('not used');
      },
    };

    const outcome = await regenerateImage({ service, store, scope: PAGE_SCOPE, nodeId: id, database });

    expect(outcome.status).toBe('blocked');
    expect(nodeOf(id).data.pendingImage).toBeUndefined();
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(before);
  });

  it('cancelling changes nothing and keeps no Asset', async () => {
    const id = await aiImage();
    const before = (await getAssetsForProject(store.getState().project.id, database)).length;
    const controller = new AbortController();
    const service: ImageService = {
      async generate() {
        controller.abort();
        return WIDE;
      },
      async edit() {
        throw new Error('not used');
      },
    };

    const outcome = await regenerateImage({ service, store, scope: PAGE_SCOPE, nodeId: id, signal: controller.signal, database });

    expect(outcome.status).toBe('cancelled');
    expect(nodeOf(id).data.pendingImage).toBeUndefined();
    expect(undoSteps()).toBe(0);
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(before);
  });

  it('a refusal is reported as failed and changes nothing', async () => {
    const id = await aiImage();
    const outcome = await regenerateImage({ service: fakeService(new ImageRefusedError('no')).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    expect(outcome.status).toBe('failed');
    expect(nodeOf(id).data.pendingImage).toBeUndefined();
    expect(undoSteps()).toBe(0);
  });

  it('regenerating again replaces the pending image: only the original and one new image', async () => {
    const id = await aiImage();
    const first = await regenerateImage({ service: fakeService(TALL).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    const second = await regenerateImage({ service: fakeService(WIDE).service, store, scope: PAGE_SCOPE, nodeId: id, database });

    if (first.status !== 'pending' || second.status !== 'pending') throw new Error('expected pending');
    expect(nodeOf(id).data.pendingImage?.assetId).toBe(second.assetId);
    expect(second.assetId).not.toBe(first.assetId);
  });
});

describe('#288 choosing and discarding the new image', () => {
  async function withPending(newImage = TALL) {
    const id = await aiImage();
    nodeOfUpdate(id, { caption: 'My fox' });
    store.temporal.getState().clear();
    await regenerateImage({ service: fakeService(newImage).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    store.temporal.getState().clear();
    return id;
  }
  const nodeOfUpdate = (id: string, patch: Record<string, unknown>) => store.getState().updateNodeData(id, patch);

  it('choosing replaces the picture, keeps the corner, width and caption, and sets the height from the new shape', async () => {
    const id = await withPending(TALL);
    const before = structuredClone(nodeOf(id));
    const pending = before.data.pendingImage!;

    expect(chooseNewImage(store, PAGE_SCOPE, id)).toEqual({ ok: true });

    const node = nodeOf(id);
    expect(node.data.assetId).toBe(pending.assetId);
    expect(node.data.pendingImage).toBeUndefined();
    expect(node.data.naturalWidth).toBe(756);
    expect(node.data.naturalHeight).toBe(1344);
    expect(node.position).toEqual(before.position);
    expect(node.width).toBe(before.width);
    expect(node.height).toBe(Math.round(before.width! * (1344 / 756)));
    expect(node.data.caption).toBe('My fox');
    expect(node.data.aiImage).toEqual(request);
    expect(pageNodes()).toContain(id);
  });

  it('choosing is one Undo step, and Undo brings back the original and the pending image', async () => {
    const id = await withPending();
    const before = structuredClone(nodeOf(id));
    chooseNewImage(store, PAGE_SCOPE, id);
    expect(undoSteps()).toBe(1);

    store.temporal.getState().undo();

    expect(nodeOf(id).data.assetId).toBe(before.data.assetId);
    expect(nodeOf(id).data.pendingImage).toEqual(before.data.pendingImage);
    expect(nodeOf(id).height).toBe(before.height);
  });

  it('discarding leaves the original alone, as one Undo step', async () => {
    const id = await withPending();
    const before = structuredClone(nodeOf(id));

    expect(discardPendingImage(store, PAGE_SCOPE, id)).toEqual({ ok: true });

    expect(nodeOf(id).data.pendingImage).toBeUndefined();
    expect(nodeOf(id).data.assetId).toBe(before.data.assetId);
    expect([nodeOf(id).width, nodeOf(id).height]).toEqual([before.width, before.height]);
    expect(undoSteps()).toBe(1);
    store.temporal.getState().undo();
    expect(nodeOf(id).data.pendingImage).toEqual(before.data.pendingImage);
  });

  it('a locked Image can neither choose nor discard, and nothing changes', async () => {
    const id = await withPending();
    store.getState().setNodeLocked(id, true);
    store.temporal.getState().clear();
    const before = structuredClone(nodeOf(id));

    expect(chooseNewImage(store, PAGE_SCOPE, id)).toMatchObject({ ok: false, reason: 'locked' });
    expect(discardPendingImage(store, PAGE_SCOPE, id)).toMatchObject({ ok: false, reason: 'locked' });
    expect(setPendingImage(store, PAGE_SCOPE, id, { assetId: 'x', naturalWidth: 1, naturalHeight: 1 })).toMatchObject({ ok: false, reason: 'locked' });

    expect(nodeOf(id)).toEqual(before);
    expect(undoSteps()).toBe(0);
  });

  it('with no pending image, choose and discard say so', async () => {
    const id = await aiImage();
    expect(chooseNewImage(store, PAGE_SCOPE, id)).toMatchObject({ ok: false, reason: 'no-pending' });
    expect(discardPendingImage(store, PAGE_SCOPE, id)).toMatchObject({ ok: false, reason: 'no-pending' });
  });

  it('works for an Image inside a Diagram, as one Undo step', async () => {
    const diagramId = store.getState().addNode({ type: 'diagram', position: { x: 0, y: 0 }, width: 600, height: 400, data: { label: 'D' } });
    const innerId = store.getState().addDiagramInnerNode([diagramId], { type: 'image', position: { x: 10, y: 10 }, width: 200, height: 100, data: { label: 'i', assetId: 'old', aiImage: request } })!;
    store.temporal.getState().clear();
    const scope = { kind: 'diagram', path: [diagramId] } as const;

    expect(setPendingImage(store, scope, innerId, { assetId: 'new', naturalWidth: 100, naturalHeight: 200 })).toEqual({ ok: true });
    expect(undoSteps()).toBe(1);
    expect(chooseNewImage(store, scope, innerId)).toEqual({ ok: true });
    expect(undoSteps()).toBe(2);

    const node = nodeOf(diagramId).data.diagram!.nodes.find((n) => n.id === innerId)!;
    expect(node.data.assetId).toBe('new');
    expect(node.data.pendingImage).toBeUndefined();
    expect([node.width, node.height]).toEqual([200, 400]);
  });
});

describe('#288 the pending image is project data', () => {
  const imageWithPending = (assetId: string, pendingId: string) =>
    ({
      id: 'img',
      type: 'image',
      position: { x: 0, y: 0 },
      data: { label: '', assetId, pendingImage: { assetId: pendingId, naturalWidth: 10, naturalHeight: 10 } },
    }) as unknown as NeuroNode;

  it('collectAssetIdsFromNode sees it, also inside a Diagram', () => {
    const ids = new Set<string>();
    collectAssetIdsFromNode(imageWithPending('a', 'b'), ids);
    expect([...ids].sort()).toEqual(['a', 'b']);

    const diagram = { id: 'd', type: 'diagram', position: { x: 0, y: 0 }, data: { label: '', diagram: { nodes: [imageWithPending('c', 'd2')], edges: [] } } } as unknown as NeuroNode;
    const inDiagram = new Set<string>();
    collectAssetIdsFromNode(diagram, inDiagram);
    expect([...inDiagram].sort()).toEqual(['c', 'd2']);
  });

  it('remapNodeAssetIds renames it', () => {
    const node = remapNodeAssetIds(imageWithPending('a', 'b'), new Map([['a', 'a2'], ['b', 'b2']]));
    expect(node.data.assetId).toBe('a2');
    expect(node.data.pendingImage?.assetId).toBe('b2');
  });

  it('is embedded in the exported .neuro.json', async () => {
    const id = await aiImage();
    const outcome = await regenerateImage({ service: fakeService(TALL).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    if (outcome.status !== 'pending') throw new Error(outcome.status);

    const parsed = JSON.parse(await exportProjectAsJsonWithAssets(store.getState(), database));

    expect(parsed.nodes[id].data.pendingImage.assetId).toBe(outcome.assetId);
    expect(parsed.assets[outcome.assetId]).toBeDefined();
    expect(parsed.assets[nodeOf(id).data.assetId as string]).toBeDefined();
  });

  it('survives the start-up sweep even when old, and a discarded one does not', async () => {
    const id = await aiImage();
    const outcome = await regenerateImage({ service: fakeService(TALL).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    if (outcome.status !== 'pending') throw new Error(outcome.status);
    await flushAutoSave(store, database);
    const later = Date.now() + 2 * 60 * 60 * 1000;
    const sweep = () => sweepUnreferencedAssets(database, { referencedInMemory: () => new Set(), otherTabsOpen: async () => false, now: later });

    expect(await sweep()).toEqual([]);

    discardPendingImage(store, PAGE_SCOPE, id);
    await flushAutoSave(store, database);
    expect(await sweep()).toEqual([outcome.assetId]);
  });

  it('is copied with a duplicated project, pointing at the copy of its Asset', async () => {
    const id = await aiImage();
    const outcome = await regenerateImage({ service: fakeService(TALL).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    if (outcome.status !== 'pending') throw new Error(outcome.status);
    await flushAutoSave(store, database);

    const copyId = await duplicateProject(database, store.getState().project.id);

    const copy = await repositoryFor(database).load(copyId!);
    const pendingId = copy!.nodes[id].data.pendingImage!.assetId;
    expect(pendingId).not.toBe(outcome.assetId);
    expect((await getAsset(pendingId, openProjectId(), database))?.projectId).toBe(copyId);
  });

  it('is not carried by a copied Image (node copy / paste)', async () => {
    const id = await aiImage();
    await regenerateImage({ service: fakeService(TALL).service, store, scope: PAGE_SCOPE, nodeId: id, database });
    const clip = buildCanvasClip(Object.values(store.getState().nodes), [], [id]);
    expect(clip!.nodes[0].data.pendingImage).toBeUndefined();
    expect(nodeOf(id).data.pendingImage).toBeDefined();
  });
});

describe('#288 image jobs', () => {
  it('a Image has one job at a time; cancelling aborts it and clears it', () => {
    const key = imageScopeKey(PAGE_SCOPE, 'n1');
    const job = startImageJob(key)!;
    expect(getImageJob(key)).toEqual({ status: 'running' });
    expect(startImageJob(key)).toBeNull();

    cancelImageJob(key);

    expect(job.signal.aborted).toBe(true);
    expect(getImageJob(key)).toBeUndefined();
  });

  it('a failed job stays until a new one starts', () => {
    const key = imageScopeKey(PAGE_SCOPE, 'n2');
    const error = new Error('x');
    startImageJob(key)!.fail(error);
    expect(getImageJob(key)).toEqual({ status: 'failed', error });
    expect(startImageJob(key)).not.toBeNull();
    cancelImageJob(key);
  });
});

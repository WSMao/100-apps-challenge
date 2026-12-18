/**
 * #290 — Editing an Image in the AI chat (spec #252).
 * Public seam: `runChatResponse` with a scripted fake model, a fake image service, the real canvas tools,
 * the real store and an in-memory IndexedDB. The result is always a pending new image, never a replacement.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, getAssetsForProject, saveAsset } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { runChatResponse, SYSTEM_PROMPT, type ChatModel, type ChatModelReply, type ChatModelRequest } from '../src/ai/chat/index.ts';
import { canvasToolDefinitions, executeCanvasToolCalls, loadProjectAssets, readCanvas } from '../src/canvasTools/index.ts';
import { appAssetSource } from '../src/canvasTools/appAssetSource.ts';
import { ImageRefusedError, type GeneratedImage, type ImageEditRequest, type ImageService } from '../src/ai/image/index.ts';
import { imageScopeKey, isImageJobRunning, PAGE_SCOPE, startImageJob } from '../src/aiImages/index.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

const EDITED: GeneratedImage = { mimeType: 'image/png', base64: pngHeaderBase64(400, 200), width: 400, height: 200 };
const done: ChatModelReply = { text: 'Done.', toolCalls: [] };
const edit = (args: Record<string, unknown>) => ({ name: 'edit_image', args });

function scriptedModel(...replies: ChatModelReply[]): ChatModel {
  let calls = 0;
  return {
    async generate() {
      const next = replies[calls++];
      if (!next) throw new Error(`the script has no reply #${calls}`);
      return next;
    },
  };
}

function fakeService(result: GeneratedImage | Error | (() => Promise<GeneratedImage>)) {
  const asked: ImageEditRequest[] = [];
  const service: ImageService = {
    async generate() {
      throw new Error('not used');
    },
    async edit(request) {
      asked.push(request);
      if (typeof result === 'function') return result();
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { service, asked };
}

/** An Image with a stored picture (imported: no `aiImage`). */
async function imageOnPage(extra: Record<string, unknown> = {}): Promise<string> {
  const assetId = `asset-${Math.random().toString(36).slice(2, 8)}`;
  await saveAsset(
    { id: assetId, projectId: store.getState().project.id, mimeType: 'image/png', dataUrl: `data:image/png;base64,${pngHeaderBase64(200, 100)}`, createdAt: 1 },
    database,
  );
  const id = store.getState().addNode({ type: 'image', position: { x: 0, y: 0 }, width: 200, height: 100, data: { label: 'x', assetId, ...extra } });
  store.temporal.getState().clear();
  return id;
}

const node = (id: string) => store.getState().nodes[id];
const undoSteps = () => store.temporal.getState().pastStates.length;

async function chat(model: ChatModel, service: ImageService | undefined) {
  const requests: ChatModelRequest[] = [];
  const spy: ChatModel = { generate: (request, options) => (requests.push(request), model.generate(request, options)) };
  const result = await runChatResponse({
    store,
    model: spy,
    userText: 'change the picture',
    getImageService: service ? () => service : undefined,
    loadAssets: (projectId) => loadProjectAssets(projectId, appAssetSource(database)),
    imageDatabase: database,
  });
  return { result, requests };
}

function toolAnswer(requests: ChatModelRequest[]) {
  const entry = requests.at(-1)!.conversation.filter((e) => e.role === 'tool').at(-1);
  if (entry?.role !== 'tool') throw new Error('no tool results');
  return entry.results[0].response as { status: string; error?: string; result?: Record<string, unknown> };
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
  database = new CreativeNeuroDB();
});

describe('#290 edit_image in the AI chat', () => {
  it('edits an Image: the result is its pending new image, the picture is kept, one Undo step', async () => {
    const id = await imageOnPage();
    const originalAsset = node(id).data.assetId;
    const { service, asked } = fakeService(EDITED);

    const { result, requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'make the sky purple' })] }, done), service);

    expect(result.end).toEqual({ kind: 'done' });
    expect(asked).toHaveLength(1);
    expect(asked[0].instruction).toBe('make the sky purple');
    expect(asked[0].image.mimeType).toBe('image/png');
    expect(node(id).data.assetId).toBe(originalAsset);
    expect(node(id).data.pendingImage).toMatchObject({ naturalWidth: 400, naturalHeight: 200 });
    expect(node(id).data.pendingImage?.assetId).not.toBe(originalAsset);
    expect(Object.values(store.getState().nodes).filter((n) => n.type === 'image')).toHaveLength(1);
    expect(undoSteps()).toBe(1);
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(2);
    expect(toolAnswer(requests).status).toBe('ok');
  });

  it('refuses when the Image already has a pending new image', async () => {
    const id = await imageOnPage({ pendingImage: { assetId: 'asset-waiting', naturalWidth: 10, naturalHeight: 10 } });
    const { service, asked } = fakeService(EDITED);
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), service);
    expect(asked).toHaveLength(0);
    expect(toolAnswer(requests).status).toBe('error');
    expect(toolAnswer(requests).error).toMatch(/new image/i);
    expect(undoSteps()).toBe(0);
  });

  it('refuses a locked Image without calling the service', async () => {
    const id = await imageOnPage({ locked: true });
    const { service, asked } = fakeService(EDITED);
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), service);
    expect(asked).toHaveLength(0);
    expect(toolAnswer(requests).error).toMatch(/locked/i);
    expect(node(id).data.pendingImage).toBeUndefined();
  });

  it('refuses something that is not an Image, or an unknown id', async () => {
    const text = store.getState().addNode({ type: 'text', position: { x: 0, y: 0 }, width: 100, height: 40, data: { label: 'hi' } });
    const { service, asked } = fakeService(EDITED);
    for (const id of [text, 'nope']) {
      const { requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), service);
      expect(toolAnswer(requests).status).toBe('error');
    }
    expect(asked).toHaveLength(0);
  });

  it('a refused edit is a tool error: no pending image and no Asset is kept', async () => {
    const id = await imageOnPage();
    const { service } = fakeService(new ImageRefusedError('no image', 'IMAGE_SAFETY'));
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), service);
    expect(toolAnswer(requests).status).toBe('error');
    expect(node(id).data.pendingImage).toBeUndefined();
    expect(undoSteps()).toBe(0);
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(1);
  });

  it('rolls the batch back and deletes the new Asset when a later call fails', async () => {
    const id = await imageOnPage();
    const { service } = fakeService(EDITED);
    const model = scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' }), edit({ id: 'nope', instruction: 'y' })] }, done);
    const { requests } = await chat(model, service);
    expect(toolAnswer(requests).status).toBe('rolledBack');
    expect(node(id).data.pendingImage).toBeUndefined();
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(1);
  });

  it('shows progress on the Image while the service works, and refuses when a job already runs', async () => {
    const id = await imageOnPage();
    let during = false;
    const { service } = fakeService(async () => {
      during = isImageJobRunning(imageScopeKey(PAGE_SCOPE, id));
      return EDITED;
    });
    await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), service);
    expect(during).toBe(true);
    expect(isImageJobRunning(imageScopeKey(PAGE_SCOPE, id))).toBe(false);

    const busy = startImageJob(imageScopeKey(PAGE_SCOPE, id))!;
    const second = fakeService(EDITED);
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), second.service);
    busy.finish();
    expect(second.asked).toHaveLength(0);
    expect(toolAnswer(requests).status).toBe('error');
  });

  it('without an image service the tool says so', async () => {
    const id = await imageOnPage();
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [edit({ id, instruction: 'x' })] }, done), undefined);
    expect(toolAnswer(requests).status).toBe('error');
  });

  it('cannot run without a prepared edit', async () => {
    const id = await imageOnPage();
    expect(executeCanvasToolCalls(store, [edit({ id, instruction: 'x' })]).ok).toBe(false);
  });
});

describe('#290 readCanvas flags a pending image', () => {
  it('marks an Image that has a new image waiting', async () => {
    const waiting = await imageOnPage({ pendingImage: { assetId: 'asset-waiting', naturalWidth: 10, naturalHeight: 10 } });
    const plain = await imageOnPage();
    const objects = readCanvas(store).objects;
    expect(objects.find((o) => o.id === waiting)?.pendingImage).toBe(true);
    expect(objects.find((o) => o.id === plain)).not.toHaveProperty('pendingImage');
  });
});

describe('#290 the tool matches what a person can do by hand', () => {
  it('takes an Image id and an instruction, like the edit dialog', () => {
    const tool = canvasToolDefinitions.find((d) => d.name === 'edit_image')!;
    expect(Object.keys(tool.parameters.properties as object).sort()).toEqual(['id', 'instruction']);
    expect(tool.parameters.required).toEqual(['id', 'instruction']);
  });

  it('the system prompt explains image editing', () => {
    expect(SYSTEM_PROMPT).toMatch(/edit_image/);
  });
});

describe('#290 the manual counterpart exists', () => {
  it('editing by hand has a bar button and a context menu item', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/components/canvas/NodeFloatingActionBar.tsx', 'utf8')).toContain('action-image-edit');
    expect(readFileSync('src/components/canvas/ContextMenu.tsx', 'utf8')).toContain('context-edit-image');
  });
});

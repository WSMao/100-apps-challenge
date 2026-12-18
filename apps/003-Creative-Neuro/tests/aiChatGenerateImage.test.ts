/**
 * #287 — Generating an image in the AI chat (spec #252).
 * Public seam: `runChatResponse` with a scripted fake model, a fake image service, the real canvas tools,
 * the real store and an in-memory IndexedDB. Also: the tool offers what the generate dialog offers.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, getAsset, getAssetsForProject, openProjectId } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { runChatResponse, SYSTEM_PROMPT, type ChatModel, type ChatModelReply, type ChatModelRequest } from '../src/ai/chat/index.ts';
import { canvasToolDefinitions, executeCanvasToolCalls, loadProjectAssets } from '../src/canvasTools/index.ts';
import { appAssetSource } from '../src/canvasTools/appAssetSource.ts';
import { ImageRefusedError, IMAGE_ASPECT_RATIOS, IMAGE_STYLES, type GeneratedImage, type ImageGenerationRequest, type ImageService } from '../src/ai/image/index.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

function freshPage() {
  store.getState().resetToSeed();
  store.getState().addPage('AI');
  store.temporal.getState().clear();
  database = new CreativeNeuroDB();
}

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

function fakeService(result: GeneratedImage | Error | ((n: number) => Promise<GeneratedImage>)) {
  const asked: ImageGenerationRequest[] = [];
  const service: ImageService = {
    async generate(request) {
      asked.push(request);
      if (typeof result === 'function') return result(asked.length);
      if (result instanceof Error) throw result;
      return result;
    },
    async edit() {
      throw new Error('not used');
    },
  };
  return { service, asked };
}

const WIDE: GeneratedImage = { mimeType: 'image/png', base64: pngHeaderBase64(1344, 756), width: 1344, height: 756 };
const done: ChatModelReply = { text: 'Done.', toolCalls: [] };
const area = { x: 1000, y: 500, width: 800, height: 600 };
const generate = (args: Record<string, unknown>) => ({ name: 'generate_image', args });

const imagesOnPage = () => {
  const s = store.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]).filter((n) => n?.type === 'image');
};
const undoSteps = () => store.temporal.getState().pastStates.length;

async function chat(model: ChatModel, service: ImageService, extra: Partial<Parameters<typeof runChatResponse>[0]> = {}) {
  const requests: ChatModelRequest[] = [];
  const spy: ChatModel = { generate: (request, options) => (requests.push(request), model.generate(request, options)) };
  const result = await runChatResponse({
    store,
    model: spy,
    userText: 'make me a picture',
    getImageService: () => service,
    loadAssets: (projectId) => loadProjectAssets(projectId, appAssetSource(database)),
    imageDatabase: database,
    ...extra,
  });
  return { result, requests };
}

function toolAnswer(requests: ChatModelRequest[]) {
  const entry = requests.at(-1)!.conversation.filter((e) => e.role === 'tool').at(-1);
  if (entry?.role !== 'tool') throw new Error('no tool results');
  return entry.results[0].response as { status: string; error?: string; result?: Record<string, unknown> };
}

describe('#287 generate_image in the AI chat', () => {
  beforeEach(freshPage);

  it('generates in the chat: an Image appears in the visible area, its Asset is stored, one Undo step', async () => {
    const { service, asked } = fakeService(WIDE);
    const model = scriptedModel({ text: '', toolCalls: [generate({ prompt: 'a red fox', aspectRatio: '16:9', style: 'photo' })] }, done);

    const { result, requests } = await chat(model, service, { getVisibleArea: () => area });

    expect(result.end).toEqual({ kind: 'done' });
    expect(asked).toEqual([{ prompt: 'a red fox', aspectRatio: '16:9', style: 'photo', transparent: false }]);
    const [image] = imagesOnPage();
    expect(image).toBeDefined();
    expect(image.position.x).toBeGreaterThanOrEqual(area.x);
    expect(image.position.y).toBeGreaterThanOrEqual(area.y);
    expect(image.data.naturalWidth).toBe(1344);
    expect(image.data.aiImage).toEqual({ prompt: 'a red fox', aspectRatio: '16:9', style: 'photo', transparent: false });
    expect(undoSteps()).toBe(1);
    const asset = await getAsset(image.data.assetId as string, openProjectId(), database);
    expect(asset?.projectId).toBe(store.getState().project.id);
    expect(toolAnswer(requests).status).toBe('ok');
    expect(toolAnswer(requests).result?.id).toBe(image.id);
  });

  it('uses defaults for ratio and style, and places at x/y when the AI gives them', async () => {
    const { service, asked } = fakeService(WIDE);
    const model = scriptedModel({ text: '', toolCalls: [generate({ prompt: 'a cat', x: 40, y: 60, transparent: true })] }, done);

    await chat(model, service, { getVisibleArea: () => area });

    expect(asked[0]).toEqual({ prompt: 'a cat', aspectRatio: '1:1', style: 'illustration', transparent: true });
    const [image] = imagesOnPage();
    expect(image.position).toEqual({ x: 40, y: 60 });
  });

  it('a service error is a tool error: the canvas and the Assets are unchanged, and the model is told', async () => {
    const { service } = fakeService(new AiProxyError('quota-exceeded', 'quota'));
    const model = scriptedModel(
      { text: '', toolCalls: [{ name: 'create_text', args: { text: 'hello' } }, generate({ prompt: 'a fox' })] },
      done,
    );
    const before = Object.keys(store.getState().nodes).length;

    const { requests } = await chat(model, service);

    expect(imagesOnPage()).toHaveLength(0);
    expect(Object.keys(store.getState().nodes)).toHaveLength(before);
    expect(undoSteps()).toBe(0);
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(0);
    const results = requests.at(-1)!.conversation.filter((e) => e.role === 'tool').at(-1);
    if (results?.role !== 'tool') throw new Error('no results');
    expect((results.results[0].response as { status: string }).status).toBe('rolledBack');
    const failed = results.results[1].response as { status: string; error: string };
    expect(failed.status).toBe('error');
    expect(failed.error).toMatch(/quota/i);
  });

  it('a refused image is reported as a tool error too', async () => {
    const { service } = fakeService(new ImageRefusedError('no image', 'IMAGE_SAFETY'));
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [generate({ prompt: 'x' })] }, done), service);
    expect(toolAnswer(requests).status).toBe('error');
    expect(imagesOnPage()).toHaveLength(0);
  });

  it('stopping while the image is being generated adds nothing and keeps no Asset', async () => {
    const controller = new AbortController();
    const { service } = fakeService(async () => {
      controller.abort();
      return WIDE;
    });
    const { result } = await chat(scriptedModel({ text: '', toolCalls: [generate({ prompt: 'x' })] }, done), service, { signal: controller.signal });

    expect(result.end).toEqual({ kind: 'stopped' });
    expect(imagesOnPage()).toHaveLength(0);
    expect(undoSteps()).toBe(0);
    expect(await getAssetsForProject(store.getState().project.id, database)).toHaveLength(0);
  });

  it('a call that fails validation does not reach the image service', async () => {
    const { service, asked } = fakeService(WIDE);
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [generate({ prompt: 'x', aspectRatio: '5:7' })] }, done), service);
    expect(asked).toHaveLength(0);
    expect(toolAnswer(requests).error).toMatch(/aspectRatio/);
  });

  it('several images in one reply are one batch and one Undo step', async () => {
    const { service, asked } = fakeService(WIDE);
    const model = scriptedModel({ text: '', toolCalls: [generate({ prompt: 'a' }), generate({ prompt: 'b' })] }, done);
    await chat(model, service, { getVisibleArea: () => area });
    expect(asked.map((r) => r.prompt)).toEqual(['a', 'b']);
    expect(imagesOnPage()).toHaveLength(2);
    expect(undoSteps()).toBe(1);
  });

  it('without an image service the tool says so', async () => {
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [generate({ prompt: 'x' })] }, done), undefined as never, {
      getImageService: undefined,
    });
    expect(toolAnswer(requests).status).toBe('error');
    expect(imagesOnPage()).toHaveLength(0);
  });
});

describe('#287 the tool offers what a person can do by hand', () => {
  const tool = canvasToolDefinitions.find((d) => d.name === 'generate_image')!;
  const props = tool.parameters.properties as Record<string, { enum?: string[] }>;

  it('offers exactly the generate dialog\'s ratios and styles', () => {
    expect(props.aspectRatio.enum).toEqual([...IMAGE_ASPECT_RATIOS]);
    expect(props.style.enum).toEqual([...IMAGE_STYLES]);
    expect(Object.keys(props).sort()).toEqual(['aspectRatio', 'prompt', 'style', 'transparent', 'x', 'y']);
  });

  it('cannot run without a prepared image (no way to make one up)', () => {
    freshPage();
    const batch = executeCanvasToolCalls(store, [generate({ prompt: 'x' })]);
    expect(batch.ok).toBe(false);
  });

  it('the system prompt says when to use it', () => {
    expect(SYSTEM_PROMPT).toContain('generate_image');
  });
});

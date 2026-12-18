/**
 * #311 - Converting an Image to a Diagram or MindMap in the AI chat (spec #253).
 * Public seam: `runChatResponse` with a scripted fake model, a fake recognizer, the real canvas tools and store,
 * and an in-memory IndexedDB. The recognition runs before the synchronous batch; the batch replaces the Image.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CreativeNeuroDB, saveAsset } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { runChatResponse, SYSTEM_PROMPT, type ChatModel, type ChatModelReply, type ChatModelRequest } from '../src/ai/chat/index.ts';
import { canvasToolDefinitions, loadProjectAssets } from '../src/canvasTools/index.ts';
import { appAssetSource } from '../src/canvasTools/appAssetSource.ts';
import { NotADiagramError, type ImageRecognition, type ImageRecognizer, type RecognitionRequest } from '../src/ai/recognition/index.ts';
import { getConversionJob } from '../src/imageToGraphic/index.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

const store = useProjectStore;
let database: CreativeNeuroDB;

const FLOW: ImageRecognition = {
  kind: 'diagram',
  direction: 'TB',
  nodes: [
    { id: 'a', text: 'Start', shape: 'rounded' },
    { id: 'b', text: 'End', shape: 'rectangle' },
  ],
  edges: [{ from: 'a', to: 'b' }],
  groups: [],
};
const MAP: ImageRecognition = {
  kind: 'mindmap',
  direction: 'LR',
  nodes: [
    { id: 'r', text: 'Center', shape: 'other' },
    { id: 'x', text: 'Idea', shape: 'other', parentId: 'r', order: 0 },
  ],
  edges: [],
  groups: [],
};
const done: ChatModelReply = { text: 'Done.', toolCalls: [] };
const convert = (args: Record<string, unknown>) => ({ name: 'convert_image_to_graphic', args });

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

function fakeRecognizer(result: ImageRecognition | Error) {
  const asked: RecognitionRequest[] = [];
  const recognizer: ImageRecognizer = {
    async recognize(request) {
      asked.push(request);
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { recognizer, asked };
}

async function imageOnPage(extra: Record<string, unknown> = {}): Promise<string> {
  const assetId = `asset-${Math.random().toString(36).slice(2, 8)}`;
  await saveAsset({ id: assetId, projectId: store.getState().project.id, mimeType: 'image/png', dataUrl: `data:image/png;base64,${pngHeaderBase64(200, 100)}`, createdAt: 1 }, database);
  const id = store.getState().addNode({ type: 'image', position: { x: 0, y: 0 }, width: 200, height: 100, data: { label: 'x', assetId, ...extra } });
  store.temporal.getState().clear();
  return id;
}

const undoSteps = () => store.temporal.getState().pastStates.length;
const pageTypes = () => {
  const s = store.getState();
  return s.pages[s.activePageId].nodeIds.map((id) => s.nodes[id]?.type);
};

async function chat(model: ChatModel, recognizer: ImageRecognizer | undefined, signal?: AbortSignal) {
  const requests: ChatModelRequest[] = [];
  const spy: ChatModel = { generate: (request, options) => (requests.push(request), model.generate(request, options)) };
  const result = await runChatResponse({
    store,
    model: spy,
    userText: 'turn the picture into a diagram',
    getRecognizer: recognizer ? () => recognizer : undefined,
    loadAssets: (projectId) => loadProjectAssets(projectId, appAssetSource(database)),
    imageDatabase: database,
    signal,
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

describe('#311 convert_image_to_graphic in the AI chat', () => {
  it('declares an optional target argument (diagram, mindmap, auto)', () => {
    const tool = canvasToolDefinitions.find((t) => t.name === 'convert_image_to_graphic')!;
    const target = (tool.parameters.properties as Record<string, { enum?: string[] }>).target;
    expect(target.enum).toEqual(['diagram', 'mindmap', 'auto']);
    expect(tool.parameters.required).toEqual(['id']);
  });

  it('recognizes first, then replaces the Image by a Diagram in one Undo step', async () => {
    const id = await imageOnPage();
    const { recognizer, asked } = fakeRecognizer(FLOW);
    const { result, requests } = await chat(scriptedModel({ text: '', toolCalls: [convert({ id, target: 'diagram' })] }, done), recognizer);
    expect(result.end).toEqual({ kind: 'done' });
    expect(asked).toHaveLength(1);
    expect(asked[0].target).toBe('diagram');
    expect(asked[0].image.mimeType).toBe('image/png');
    expect(pageTypes()).toEqual(['diagram']);
    expect(undoSteps()).toBe(1);
    expect(toolAnswer(requests).status).toBe('ok');
    expect(toolAnswer(requests).result).toMatchObject({ kind: 'diagram', deletedId: id });
    expect(getConversionJob(id)).toBeUndefined();
  });

  it('target defaults to auto and a mind map picture becomes a MindMap', async () => {
    const id = await imageOnPage();
    const { recognizer, asked } = fakeRecognizer(MAP);
    await chat(scriptedModel({ text: '', toolCalls: [convert({ id })] }, done), recognizer);
    expect(asked[0].target).toBe('auto');
    expect(pageTypes()).toEqual(['mindmap']);
  });

  it('on a recognition failure nothing changes, the Image keeps no job and the AI is told why', async () => {
    const id = await imageOnPage();
    const { recognizer } = fakeRecognizer(new NotADiagramError());
    const { requests } = await chat(scriptedModel({ text: '', toolCalls: [convert({ id })] }, done), recognizer);
    expect(pageTypes()).toEqual(['image']);
    expect(undoSteps()).toBe(0);
    expect(toolAnswer(requests).status).toBe('error');
    expect(toolAnswer(requests).error).toMatch(/flowchart|mind map/i);
    expect(getConversionJob(id)).toBeUndefined();
  });

  it('fails cleanly without a recognizer, for a locked Image and for an unknown id', async () => {
    const locked = await imageOnPage({ locked: true });
    const a = await chat(scriptedModel({ text: '', toolCalls: [convert({ id: locked })] }, done), undefined);
    expect(toolAnswer(a.requests).status).toBe('error');
    const { recognizer, asked } = fakeRecognizer(FLOW);
    const b = await chat(scriptedModel({ text: '', toolCalls: [convert({ id: locked })] }, done), recognizer);
    expect(toolAnswer(b.requests).status).toBe('error');
    const c = await chat(scriptedModel({ text: '', toolCalls: [convert({ id: 'nope' })] }, done), recognizer);
    expect(toolAnswer(c.requests).status).toBe('error');
    expect(asked).toHaveLength(0);
    expect(pageTypes()).toEqual(['image']);
  });

  it('refuses a second call for the same Image in one reply', async () => {
    const id = await imageOnPage();
    const { recognizer, asked } = fakeRecognizer(FLOW);
    await chat(scriptedModel({ text: '', toolCalls: [convert({ id }), convert({ id })] }, done), recognizer);
    expect(asked).toHaveLength(1);
    expect(pageTypes()).toEqual(['image']);
  });

  it('a stop before the batch leaves the canvas and the job registry as they were', async () => {
    const id = await imageOnPage();
    const controller = new AbortController();
    const recognizer: ImageRecognizer = {
      async recognize() {
        controller.abort();
        return FLOW;
      },
    };
    const { result } = await chat(scriptedModel({ text: '', toolCalls: [convert({ id })] }, done), recognizer, controller.signal);
    expect(result.end.kind).toBe('stopped');
    expect(pageTypes()).toEqual(['image']);
    expect(getConversionJob(id)).toBeUndefined();
  });

  it('the system prompt has a subsection for it', () => {
    expect(SYSTEM_PROMPT).toContain('### Converting an image to a diagram (#311)');
    expect(SYSTEM_PROMPT).toContain('convert_image_to_graphic');
  });
});

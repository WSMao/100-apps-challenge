/**
 * #305 — Converting an Image in the background and confirming it (spec #253).
 * Public seams: `runImageConversion` with a fake recognizer, the job registry (`getConversionJob`,
 * `cancelConversionJob`), and `confirmImageConversion` against the real store.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  cancelConversionJob,
  confirmImageConversion,
  discardConversionJob,
  getConversionJob,
  runImageConversion,
  type ConversionOutcome,
} from '../src/imageToGraphic/index.ts';
import { parseRecognition, NotADiagramError, type ImageRecognizer, type RecognitionRequest } from '../src/ai/recognition/index.ts';
import { startImageJob } from '../src/aiImages/index.ts';
import { PAGE_SCOPE } from '../src/aiImages/index.ts';
import type { DiagramDocument } from '../src/types/index.ts';
import { validateFlowchartMermaidSyntax } from '../src/engine/index.ts';

const store = useProjectStore;
const SAMPLE = parseRecognition(
  JSON.stringify({
    kind: 'diagram',
    direction: 'TB',
    nodes: [
      { id: 'a', text: 'Start', shape: 'pill' },
      { id: 'b', text: '結束', shape: 'rectangle' },
    ],
    edges: [{ from: 'a', to: 'b', label: '下一步', directed: true }],
  })
);

function fakeRecognizer(result: ReturnType<typeof parseRecognition> | Error, gate?: Promise<void>) {
  const asked: RecognitionRequest[] = [];
  const recognizer: ImageRecognizer = {
    async recognize(request, { signal } = {}) {
      asked.push(request);
      if (gate) await gate;
      if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
      if (result instanceof Error) throw result;
      return result;
    },
  };
  return { recognizer, asked };
}

const loadImage = async () => ({ mimeType: 'image/png', base64: 'AAAA' });
const nodeOf = (id: string) => store.getState().nodes[id];
const pageIds = () => store.getState().pages[store.getState().activePageId].nodeIds;
const undoSteps = () => store.temporal.getState().pastStates.length;

function addImage(over: Record<string, unknown> = {}): string {
  const id = store.getState().addNode({
    type: 'image',
    position: { x: 200, y: 100 },
    width: 300,
    height: 200,
    data: { assetId: 'asset-1', naturalWidth: 600, naturalHeight: 400 },
    ...over,
  } as never);
  store.temporal.getState().clear();
  return id;
}

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Convert');
  store.temporal.getState().clear();
});

describe('#305 background conversion job', () => {
  it('goes converting then converted; the recognizer got the picture and the target; the project is untouched', async () => {
    const id = addImage();
    let open!: () => void;
    const { recognizer, asked } = fakeRecognizer(SAMPLE, new Promise<void>((r) => (open = r)));
    const before = JSON.stringify(store.getState().nodes);

    const running = runImageConversion({ store, imageId: id, target: 'diagram', recognizer, loadImage });
    await Promise.resolve();
    expect(getConversionJob(id)?.status).toBe('converting');
    // Other editing goes on meanwhile.
    store.getState().updateNodeData(id, { label: 'caption' } as never);
    open();
    const outcome = await running;

    expect(outcome.status).toBe('converted');
    const job = getConversionJob(id);
    expect(job?.status).toBe('converted');
    expect(asked[0]).toEqual({ image: { mimeType: 'image/png', base64: 'AAAA' }, target: 'diagram' });
    expect(job?.status === 'converted' && job.result.kind).toBe('diagram');
    expect(JSON.stringify(store.getState().nodes)).not.toBe(before); // only the caption edit
    expect(pageIds()).toContain(id);
    discardConversionJob(id);
    expect(getConversionJob(id)).toBeUndefined();
  });

  it('cancelling stops the work and leaves the Image idle', async () => {
    const id = addImage();
    let open!: () => void;
    const { recognizer } = fakeRecognizer(SAMPLE, new Promise<void>((r) => (open = r)));
    const running = runImageConversion({ store, imageId: id, target: 'diagram', recognizer, loadImage });
    await Promise.resolve();
    cancelConversionJob(id);
    open();
    expect((await running).status).toBe('cancelled');
    expect(getConversionJob(id)).toBeUndefined();
  });

  it('a failure is kept for the overlay and the canvas does not change', async () => {
    const id = addImage();
    const before = JSON.stringify(store.getState().nodes);
    const error = new NotADiagramError('no');
    const outcome = await runImageConversion({ store, imageId: id, target: 'diagram', recognizer: fakeRecognizer(error).recognizer, loadImage });
    expect(outcome.status).toBe('failed');
    const job = getConversionJob(id);
    expect(job).toMatchObject({ status: 'failed', error });
    expect(JSON.stringify(store.getState().nodes)).toBe(before);
    expect(undoSteps()).toBe(0);
    discardConversionJob(id);
  });

  it('refuses a second job for the same Image, an Image without picture, and one busy with another AI job', async () => {
    const id = addImage();
    let open!: () => void;
    const { recognizer } = fakeRecognizer(SAMPLE, new Promise<void>((r) => (open = r)));
    const first = runImageConversion({ store, imageId: id, target: 'diagram', recognizer, loadImage });
    await Promise.resolve();
    const second = await runImageConversion({ store, imageId: id, target: 'diagram', recognizer, loadImage });
    expect(second.status).toBe('blocked');
    open();
    await first;
    discardConversionJob(id);

    const empty = addImage({ data: {} });
    expect((await runImageConversion({ store, imageId: empty, target: 'diagram', recognizer, loadImage })).status).toBe('blocked');

    const busy = addImage();
    const job = startImageJob(busy)!;
    expect((await runImageConversion({ store, imageId: busy, target: 'diagram', recognizer, loadImage })).status).toBe('blocked');
    job.finish();
  });
});

describe('#305 confirming a conversion', () => {
  async function converted(id: string): Promise<Extract<ConversionOutcome, { status: 'converted' }>> {
    const outcome = await runImageConversion({ store, imageId: id, target: 'diagram', recognizer: fakeRecognizer(SAMPLE).recognizer, loadImage });
    if (outcome.status !== 'converted') throw new Error(outcome.status);
    return outcome;
  }

  it('in one Undo step deletes the Image and puts the Diagram centered on it, with Mermaid in sync', async () => {
    const id = addImage();
    const { result } = await converted(id);

    const confirmed = confirmImageConversion(store, id, result);

    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) return;
    expect(nodeOf(id)).toBeUndefined();
    const diagram = nodeOf(confirmed.diagramId);
    expect(diagram.type).toBe('diagram');
    const cx = diagram.position.x + (diagram.width ?? 0) / 2;
    const cy = diagram.position.y + (diagram.height ?? 0) / 2;
    expect(cx).toBeCloseTo(200 + 150, 5);
    expect(cy).toBeCloseTo(100 + 100, 5);
    const doc = diagram.data.diagram as DiagramDocument;
    expect(doc.nodes.map((n) => n.data.label)).toEqual(['Start', '結束']);
    expect(doc.mermaidSyncEnabled).toBe(true);
    expect(validateFlowchartMermaidSyntax(doc.mermaidCode)).toBeNull();
    expect(undoSteps()).toBe(1);
    expect(getConversionJob(id)).toBeUndefined();

    store.temporal.getState().undo();
    expect(nodeOf(id)).toBeDefined();
    expect(nodeOf(confirmed.diagramId)).toBeUndefined();
    expect(pageIds()).toContain(id);
  });

  it('refuses a locked Image and changes nothing', async () => {
    const id = addImage();
    const { result } = await converted(id);
    store.getState().updateNodeData(id, { locked: true } as never);
    store.temporal.getState().clear();
    const before = JSON.stringify(store.getState().nodes);

    const confirmed = confirmImageConversion(store, id, result);

    expect(confirmed.ok).toBe(false);
    expect(JSON.stringify(store.getState().nodes)).toBe(before);
    expect(undoSteps()).toBe(0);
  });

  it('refuses when the Image is gone', async () => {
    const id = addImage();
    const { result } = await converted(id);
    store.getState().batchDelete([id], []);
    expect(confirmImageConversion(store, id, result).ok).toBe(false);
  });
});

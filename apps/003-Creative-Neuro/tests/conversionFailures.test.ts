/**
 * #308 — Conversion failures, retry, cancel on delete and parallel Images (spec #253).
 * Public seams: `runImageConversion` / `retryImageConversion` with fake recognizers, the job registry,
 * `watchConversionImages` (cancel when the Image is deleted) and `convertErrorNotice`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  getConversionJob,
  retryImageConversion,
  runImageConversion,
  watchConversionImages,
  discardConversionJob,
} from '../src/imageToGraphic/index.ts';
import { parseRecognition, NotADiagramError, UnreadableImageError, type ImageRecognizer } from '../src/ai/recognition/index.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { convertErrorNotice } from '../src/components/imageToGraphic/convertErrorNotice.ts';
import { en } from '../src/i18n/en.ts';
import { zhTW } from '../src/i18n/zh-TW.ts';

const store = useProjectStore;
const SAMPLE = parseRecognition(
  JSON.stringify({ kind: 'diagram', direction: 'TB', nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }, { id: 'b', text: 'B', shape: 'rectangle' }], edges: [{ from: 'a', to: 'b', directed: true }] })
);
const loadImage = async () => ({ mimeType: 'image/png', base64: 'AAAA' });

/** A recognizer whose each call waits for `release()`, honours the abort signal, then answers `answer`. */
function gated(answer: () => unknown = () => SAMPLE) {
  const waiting: Array<() => void> = [];
  let calls = 0;
  let aborted = 0;
  const recognizer: ImageRecognizer = {
    recognize(_req, { signal } = {}) {
      calls++;
      return new Promise((resolve, reject) => {
        signal?.addEventListener('abort', () => { aborted++; reject(new DOMException('cancelled', 'AbortError')); }, { once: true });
        waiting.push(() => {
          const a = answer();
          if (a instanceof Error) reject(a);
          else resolve(a as never);
        });
      });
    },
  };
  return { recognizer, release: (i = 0) => waiting[i](), calls: () => calls, aborted: () => aborted };
}

function addImage(x = 200): string {
  const id = store.getState().addNode({ type: 'image', position: { x, y: 100 }, width: 300, height: 200, data: { assetId: `asset-${x}`, naturalWidth: 600, naturalHeight: 400 } } as never);
  store.temporal.getState().clear();
  return id;
}
const flush = () => new Promise((r) => setTimeout(r, 0));
let stop: () => void;

beforeEach(() => {
  store.getState().resetToSeed();
  store.getState().addPage('Failures');
  store.temporal.getState().clear();
  stop?.();
  stop = watchConversionImages(store);
});

describe('#308 failure and retry', () => {
  it('keeps the error on the Image, then Retry runs the same target again and can succeed', async () => {
    const id = addImage();
    let fail = true;
    const g = gated(() => (fail ? new UnreadableImageError('x') : SAMPLE));
    const first = runImageConversion({ store, imageId: id, target: 'mindmap', recognizer: g.recognizer, loadImage });
    await flush();
    g.release(0);
    expect((await first).status).toBe('failed');
    expect(getConversionJob(id)).toMatchObject({ status: 'failed', target: 'mindmap' });

    fail = false;
    const retry = retryImageConversion({ store, imageId: id, recognizer: g.recognizer, loadImage });
    await flush();
    expect(getConversionJob(id)?.status).toBe('converting');
    g.release(1);
    expect((await retry).status).toBe('converted');
    expect(getConversionJob(id)?.status).toBe('converted');
    discardConversionJob(id);
  });

  it('Retry does nothing when there is no failed job', async () => {
    const id = addImage();
    const g = gated();
    expect((await retryImageConversion({ store, imageId: id, recognizer: g.recognizer, loadImage })).status).toBe('blocked');
    expect(g.calls()).toBe(0);
  });

  it('tells each failure apart, in both languages', () => {
    for (const m of [en, zhTW]) {
      const texts = [
        convertErrorNotice(new NotADiagramError('x'), m).text,
        convertErrorNotice(new UnreadableImageError('x'), m).text,
        convertErrorNotice(new AiProxyError('invalid-key', 'DEV-key'), m).text,
        convertErrorNotice(new AiProxyError('quota-exceeded', 'DEV-quota'), m).text,
        convertErrorNotice(new AiProxyError('upstream-error', 'DEV-boom'), m).text,
        convertErrorNotice(new Error('DEV-weird'), m).text,
      ];
      expect(new Set(texts).size).toBe(texts.length);
      expect(texts.some((t) => /DEV-/.test(t))).toBe(false);
    }
    expect(convertErrorNotice(new NotADiagramError('x'), zhTW).text).toContain('流程圖');
  });
});

describe('#308 delete cancels', () => {
  it('deleting a converting Image aborts the recognizer call and clears the job', async () => {
    const id = addImage();
    const g = gated();
    const run = runImageConversion({ store, imageId: id, target: 'diagram', recognizer: g.recognizer, loadImage });
    await flush();
    store.getState().batchDelete([id]);
    expect((await run).status).toBe('cancelled');
    expect(g.aborted()).toBe(1);
    expect(getConversionJob(id)).toBeUndefined();
  });

  it('deleting an Image that holds a converted result or an error drops it', async () => {
    const ok = addImage(100);
    const bad = addImage(500);
    const g = gated();
    const r1 = runImageConversion({ store, imageId: ok, target: 'diagram', recognizer: g.recognizer, loadImage });
    await flush();
    g.release(0);
    await r1;
    const r2 = runImageConversion({ store, imageId: bad, target: 'diagram', recognizer: gated(() => new Error('x')).recognizer, loadImage });
    await flush(); // r2 stays converting: delete cancels it too
    store.getState().batchDelete([ok, bad]);
    expect(getConversionJob(ok)).toBeUndefined();
    expect(getConversionJob(bad)).toBeUndefined();
    expect((await r2).status).toBe('cancelled');
  });

  it('moving or resizing the Image does not disturb the conversion', async () => {
    const id = addImage();
    const g = gated();
    const run = runImageConversion({ store, imageId: id, target: 'diagram', recognizer: g.recognizer, loadImage });
    await flush();
    store.getState().updateNodePosition?.(id, { x: 900, y: 900 });
    store.getState().updateNode?.(id, { width: 150, height: 100 } as never);
    store.getState().updateNodeData(id, { label: 'moved' } as never);
    expect(getConversionJob(id)?.status).toBe('converting');
    g.release(0);
    expect((await run).status).toBe('converted');
    discardConversionJob(id);
  });
});

describe('#308 several Images at once', () => {
  it('each Image has its own state: one converts, one fails, one is cancelled', async () => {
    const a = addImage(0);
    const b = addImage(400);
    const c = addImage(800);
    const ga = gated();
    const gb = gated(() => new NotADiagramError('no'));
    const gc = gated();
    const ra = runImageConversion({ store, imageId: a, target: 'diagram', recognizer: ga.recognizer, loadImage });
    const rb = runImageConversion({ store, imageId: b, target: 'diagram', recognizer: gb.recognizer, loadImage });
    const rc = runImageConversion({ store, imageId: c, target: 'diagram', recognizer: gc.recognizer, loadImage });
    await flush();
    expect([a, b, c].map((i) => getConversionJob(i)?.status)).toEqual(['converting', 'converting', 'converting']);
    gb.release(0);
    await rb;
    expect([a, b, c].map((i) => getConversionJob(i)?.status)).toEqual(['converting', 'failed', 'converting']);
    store.getState().batchDelete([c]);
    ga.release(0);
    expect((await ra).status).toBe('converted');
    expect((await rc).status).toBe('cancelled');
    expect([a, b, c].map((i) => getConversionJob(i)?.status)).toEqual(['converted', 'failed', undefined]);
    discardConversionJob(a);
    discardConversionJob(b);
  });
});

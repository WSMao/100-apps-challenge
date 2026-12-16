/**
 * #309 — SVG, WebP, JPEG and PNG pictures can be converted (spec #253).
 * Public seams: `prepareRecognitionImage` (with a fake rasterizer) and `runImageConversion` + a fake recognizer.
 */
import { describe, it, expect } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  prepareRecognitionImage,
  ImageNotRasterizableError,
  runImageConversion,
} from '../src/imageToGraphic/index.ts';
import { parseRecognition, type ImageRecognizer, type RecognitionRequest } from '../src/ai/recognition/index.ts';
import { convertErrorNotice } from '../src/components/imageToGraphic/convertErrorNotice.ts';
import { en } from '../src/i18n/en.ts';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');
const bytes64 = (...n: number[]) => Buffer.from(n).toString('base64');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
const PNG_OUT = { mimeType: 'image/png', base64: 'UE5HLU9VVA==' };

describe('prepareRecognitionImage', () => {
  it('rasterizes an SVG to PNG', async () => {
    const seen: string[] = [];
    const out = await prepareRecognitionImage(
      { mimeType: 'image/svg+xml', base64: b64(SVG) },
      { rasterize: async (svg) => (seen.push(svg), PNG_OUT) }
    );
    expect(out).toEqual(PNG_OUT);
    expect(seen).toEqual([SVG]);
  });

  it('recognizes an SVG stored with the wrong mime type (empty File.type became image/png)', async () => {
    const out = await prepareRecognitionImage(
      { mimeType: 'image/png', base64: b64(`<?xml version="1.0"?>\n${SVG}`) },
      { rasterize: async () => PNG_OUT }
    );
    expect(out).toEqual(PNG_OUT);
  });

  it.each([
    ['image/webp', 'RIFF\u0000\u0000\u0000\u0000WEBP'],
    ['image/jpeg', 'ÿØÿà'],
    ['image/png', '\u0089PNG\r\n\u001a\n'],
  ])('sends %s as is, with its own mime type', async (mimeType) => {
    const picture = { mimeType, base64: 'AAAA' };
    const out = await prepareRecognitionImage(picture, { rasterize: async () => { throw new Error('must not rasterize'); } });
    expect(out).toEqual(picture);
  });

  it('fixes a wrong raster mime type from the bytes', async () => {
    const webp = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1').toString('base64');
    const out = await prepareRecognitionImage({ mimeType: 'image/png', base64: webp }, { rasterize: async () => PNG_OUT });
    expect(out).toEqual({ mimeType: 'image/webp', base64: webp });
    const jpg = bytes64(0xff, 0xd8, 0xff, 0xe0, 1, 2);
    expect((await prepareRecognitionImage({ mimeType: 'image/png', base64: jpg }, { rasterize: async () => PNG_OUT })).mimeType).toBe('image/jpeg');
  });

  it('throws ImageNotRasterizableError when the SVG cannot be turned into a bitmap', async () => {
    const picture = { mimeType: 'image/svg+xml', base64: b64('<svg') };
    await expect(prepareRecognitionImage(picture, { rasterize: async () => null })).rejects.toBeInstanceOf(ImageNotRasterizableError);
    await expect(prepareRecognitionImage(picture, { rasterize: async () => { throw new Error('boom'); } })).rejects.toBeInstanceOf(ImageNotRasterizableError);
  });
});

describe('runImageConversion with formats', () => {
  const SAMPLE = parseRecognition(JSON.stringify({ kind: 'diagram', direction: 'TB', nodes: [{ id: 'a', text: 'A', shape: 'rectangle' }], edges: [] }));
  const setup = (picture: { mimeType: string; base64: string }) => {
    const store = useProjectStore;
    store.getState().resetToSeed();
    store.getState().addPage('Formats');
    const id = store.getState().addNode({ type: 'image', position: { x: 0, y: 0 }, width: 300, height: 200, data: { assetId: 'asset-1', naturalWidth: 600, naturalHeight: 400 } } as never);
    const asked: RecognitionRequest[] = [];
    const recognizer: ImageRecognizer = { recognize: async (r) => (asked.push(r), SAMPLE) };
    return { store, id, asked, recognizer, loadImage: async () => picture };
  };

  it('rasterizes an SVG before the request (default hook) and sends PNG', async () => {
    const s = setup({ mimeType: 'image/svg+xml', base64: b64(SVG) });
    const out = await runImageConversion({ store: s.store, imageId: s.id, target: 'diagram', recognizer: s.recognizer, loadImage: s.loadImage, rasterize: async () => PNG_OUT });
    expect(out.status).toBe('converted');
    expect(s.asked[0].image).toEqual(PNG_OUT);
  });

  it('sends a WebP with the webp mime type', async () => {
    const webp = Buffer.from('RIFF\u0000\u0000\u0000\u0000WEBPVP8 ', 'latin1').toString('base64');
    const s = setup({ mimeType: 'image/webp', base64: webp });
    await runImageConversion({ store: s.store, imageId: s.id, target: 'diagram', recognizer: s.recognizer, loadImage: s.loadImage });
    expect(s.asked[0].image).toEqual({ mimeType: 'image/webp', base64: webp });
  });

  it('fails with a clear error and no recognizer call when the SVG cannot be rasterized', async () => {
    const s = setup({ mimeType: 'image/svg+xml', base64: b64('<svg') });
    const before = JSON.stringify(s.store.getState().nodes);
    const out = await runImageConversion({ store: s.store, imageId: s.id, target: 'diagram', recognizer: s.recognizer, loadImage: s.loadImage, rasterize: async () => null });
    expect(out.status).toBe('failed');
    expect(out.status === 'failed' && out.error).toBeInstanceOf(ImageNotRasterizableError);
    expect(s.asked).toHaveLength(0);
    expect(JSON.stringify(s.store.getState().nodes)).toBe(before);
  });

  it('shows a dedicated message for an SVG that cannot be rasterized', () => {
    expect(convertErrorNotice(new ImageNotRasterizableError(), en).text).toBe(en.aiImageConvert.errors.svgUnreadable);
  });
});

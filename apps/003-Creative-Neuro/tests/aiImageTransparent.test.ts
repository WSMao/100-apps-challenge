/**
 * #285 — transparent background (spec #252): the request asks the model for it, the Image remembers it,
 * and the Image node does not paint an opaque fill behind a transparent picture.
 */
import { describe, it, expect, vi } from 'vitest';
import { createGeminiImageService } from '../src/ai/image/index.ts';
import { imageNodeBackground } from '../src/components/canvas/nodes/imageNodeBackground.ts';
import { pngHeaderBase64 } from './helpers/imageSamples.ts';

function fakeFetch() {
  const sent: Array<{ body: any }> = [];
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return Response.json({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: pngHeaderBase64(192, 108) } }] }, finishReason: 'STOP' }],
    });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, sent };
}

describe('#285 transparent request', () => {
  it('asks for background TRANSPARENT when transparent is set', async () => {
    const { fetch, sent } = fakeFetch();
    await createGeminiImageService({ fetch }).generate({ prompt: 'a fox', aspectRatio: '1:1', style: 'flat-icon', transparent: true });
    expect(sent[0].body.generationConfig.imageConfig).toEqual({ aspectRatio: '1:1', imageSize: '1K', background: 'TRANSPARENT' });
  });

  it('sends no background field otherwise', async () => {
    for (const transparent of [undefined, false]) {
      const { fetch, sent } = fakeFetch();
      await createGeminiImageService({ fetch }).generate({ prompt: 'a fox', aspectRatio: '1:1', style: 'photo', transparent });
      expect(sent[0].body.generationConfig.imageConfig).toEqual({ aspectRatio: '1:1', imageSize: '1K' });
    }
  });
});

describe('#285 Image node background', () => {
  it('keeps the light and dark fallback for ordinary images', () => {
    expect(imageNodeBackground({}, false)).toBe('rgba(255, 255, 255, 0.9)');
    expect(imageNodeBackground({}, true)).toBe('rgba(15, 23, 42, 0.8)');
  });
  it('uses an explicit colour', () => {
    expect(imageNodeBackground({ backgroundColor: '#ff0000' }, false)).toBe('#ff0000');
  });
  it('is transparent when the node says transparent', () => {
    expect(imageNodeBackground({ backgroundColor: 'transparent' }, false)).toBe('transparent');
    expect(imageNodeBackground({ backgroundColor: 'transparent' }, true)).toBe('transparent');
  });
  it('is transparent for an AI image generated with a transparent background', () => {
    const aiImage = { prompt: 'x', aspectRatio: '1:1', style: 'photo', transparent: true };
    expect(imageNodeBackground({ aiImage }, false)).toBe('transparent');
    expect(imageNodeBackground({ aiImage, backgroundColor: '#00ff00' }, false)).toBe('#00ff00');
  });
});

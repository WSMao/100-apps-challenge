/**
 * #292 — Gemini image service (spec #252): a description and settings go through `/api/ai` as a
 * `generateContent` request, and the image comes back from the answer's `inlineData` part.
 * Public seam: `createGeminiImageService({ fetch })` with fixed request / answer samples.
 */
import { describe, it, expect, vi } from 'vitest';
import { createGeminiImageService, GEMINI_IMAGE_MODEL_ID, ImageRefusedError } from '../src/ai/image/index.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { jpegHeaderBase64, pngHeaderBase64 } from './helpers/imageSamples.ts';

function fakeFetch(answer: unknown, status = 200) {
  const sent: Array<{ model: string; method: string; body: any }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/api/ai');
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(answer, { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, sent };
}

const answer = (parts: unknown[], finishReason = 'STOP') => ({
  candidates: [{ content: { role: 'model', parts }, finishReason }],
});
const PNG_16_9 = pngHeaderBase64(1344, 756);
const imageAnswer = answer([{ inlineData: { mimeType: 'image/png', data: PNG_16_9 } }]);

describe('#292 Gemini image service: request', () => {
  it('sends the description with the style words as text, and the aspect ratio as imageConfig, to the image model', async () => {
    const { fetch, sent } = fakeFetch(imageAnswer);

    await createGeminiImageService({ fetch }).generate({ prompt: 'a red fox in the snow', aspectRatio: '16:9', style: 'flat-icon' });

    expect(sent).toHaveLength(1);
    const [{ model, method, body }] = sent;
    expect(model).toBe('gemini-nano-banana-3');
    expect(model).toBe(GEMINI_IMAGE_MODEL_ID);
    expect(method).toBe('generateContent');
    expect(body.contents).toHaveLength(1);
    expect(body.contents[0].role).toBe('user');
    const text: string = body.contents[0].parts.map((p: { text?: string }) => p.text ?? '').join(' ');
    expect(text).toContain('a red fox in the snow');
    expect(text.toLowerCase()).toContain('flat');
    expect(text.toLowerCase()).toContain('icon');
    expect(body.generationConfig.responseModalities).toEqual(['IMAGE']);
    expect(body.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '1K' });
    expect(body.generationConfig.maxOutputTokens).toBeUndefined();
  });

  it('puts different words in the prompt for each style', async () => {
    const texts = new Set<string>();
    for (const style of ['photo', 'illustration', 'flat-icon', 'hand-drawn', 'line-art'] as const) {
      const { fetch, sent } = fakeFetch(imageAnswer);
      await createGeminiImageService({ fetch }).generate({ prompt: 'a cat', aspectRatio: '1:1', style });
      texts.add(JSON.stringify(sent[0].body.contents));
    }
    expect(texts.size).toBe(5);
  });

  it('edit sends the instruction and the image as inlineData', async () => {
    const { fetch, sent } = fakeFetch(imageAnswer);

    await createGeminiImageService({ fetch }).edit({ image: { mimeType: 'image/png', base64: 'AAAA' }, instruction: 'make it blue' });

    const parts = sent[0].body.contents[0].parts;
    expect(parts).toContainEqual({ inlineData: { mimeType: 'image/png', data: 'AAAA' } });
    expect(parts.map((p: { text?: string }) => p.text ?? '').join(' ')).toContain('make it blue');
    expect(sent[0].body.generationConfig.responseModalities).toEqual(['IMAGE']);
  });

  it('edit asks for a transparent background only when the source image is transparent', async () => {
    const plain = fakeFetch(imageAnswer);
    await createGeminiImageService({ fetch: plain.fetch }).edit({ image: { mimeType: 'image/png', base64: 'AAAA' }, instruction: 'x' });
    expect(plain.sent[0].body.generationConfig.imageConfig.background).toBeUndefined();

    const clear = fakeFetch(imageAnswer);
    await createGeminiImageService({ fetch: clear.fetch }).edit({ image: { mimeType: 'image/png', base64: 'AAAA' }, instruction: 'x', transparent: true });
    expect(clear.sent[0].body.generationConfig.imageConfig.background).toBe('TRANSPARENT');
  });
});

describe('#292 Gemini image service: response', () => {
  it('returns the first image part, with the size read from the PNG header, skipping text and thought parts', async () => {
    const { fetch } = fakeFetch(
      answer([
        { text: 'planning…', thought: true, inlineData: { mimeType: 'image/png', data: pngHeaderBase64(10, 10) } },
        { text: 'Here is your fox.' },
        { inlineData: { mimeType: 'image/png', data: PNG_16_9 } },
      ])
    );

    await expect(
      createGeminiImageService({ fetch }).generate({ prompt: 'fox', aspectRatio: '16:9', style: 'photo' })
    ).resolves.toEqual({ mimeType: 'image/png', base64: PNG_16_9, width: 1344, height: 756 });
  });

  it('reads the size of a JPEG answer too', async () => {
    const jpeg = jpegHeaderBase64(1152, 864);
    const { fetch } = fakeFetch(answer([{ inlineData: { mimeType: 'image/jpeg', data: jpeg } }]));

    const image = await createGeminiImageService({ fetch }).generate({ prompt: 'fox', aspectRatio: '4:3', style: 'photo' });

    expect(image).toMatchObject({ mimeType: 'image/jpeg', width: 1152, height: 864 });
  });

  it('refuses when the prompt was blocked', async () => {
    const { fetch } = fakeFetch({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } });

    const result = createGeminiImageService({ fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' });

    await expect(result).rejects.toBeInstanceOf(ImageRefusedError);
    await expect(result).rejects.toMatchObject({ reason: 'PROHIBITED_CONTENT' });
  });

  it('refuses when the image was blocked or there is no image part', async () => {
    const blocked = fakeFetch(answer([{ text: 'I cannot draw that.' }], 'IMAGE_SAFETY'));
    await expect(
      createGeminiImageService({ fetch: blocked.fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' })
    ).rejects.toMatchObject({ name: 'ImageRefusedError', reason: 'IMAGE_SAFETY' });

    const textOnly = fakeFetch(answer([{ text: 'Sure! Imagine a fox.' }]));
    await expect(
      createGeminiImageService({ fetch: textOnly.fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' })
    ).rejects.toBeInstanceOf(ImageRefusedError);

    const empty = fakeFetch({ candidates: [] });
    await expect(
      createGeminiImageService({ fetch: empty.fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' })
    ).rejects.toBeInstanceOf(ImageRefusedError);
  });

  it('passes proxy errors (Key, quota) through as AiProxyError with their code', async () => {
    const quota = fakeFetch({ error: { code: 'quota-exceeded', message: 'Rate limited', upstreamStatus: 429 } }, 429);
    const result = createGeminiImageService({ fetch: quota.fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' });
    await expect(result).rejects.toBeInstanceOf(AiProxyError);
    await expect(result).rejects.toMatchObject({ code: 'quota-exceeded' });

    const key = fakeFetch({ error: { code: 'invalid-key', message: 'bad key' } }, 401);
    await expect(
      createGeminiImageService({ fetch: key.fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' })
    ).rejects.toMatchObject({ code: 'invalid-key' });
  });

  it('an abort rejects with an AbortError', async () => {
    const controller = new AbortController();
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      controller.abort();
      init?.signal?.throwIfAborted();
      return Response.json(imageAnswer);
    }) as unknown as typeof globalThis.fetch;

    await expect(
      createGeminiImageService({ fetch }).generate({ prompt: 'x', aspectRatio: '1:1', style: 'photo' }, { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

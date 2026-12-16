/**
 * #272 — Gemini transcription (spec #249): recorded audio goes through `/api/ai` as `inlineData`
 * in a `generateContent` request, and Gemini's answer comes back as the transcribed text.
 * Public seam: `createGeminiTranscriber({ fetch }).transcribe(audio)` with fixed samples.
 */
import { describe, it, expect, vi } from 'vitest';
import { createGeminiTranscriber, TranscriptionError } from '../src/ai/voice/index.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';

/** "hello" as bytes: base64 "aGVsbG8=". */
const audio = new Blob([new Uint8Array([104, 101, 108, 108, 111])], { type: 'audio/webm;codecs=opus' });

function fakeFetch(answer: unknown, status = 200) {
  const sent: Array<{ model: string; method: string; body: any }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/api/ai');
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(answer, { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, sent };
}

const answer = (parts: unknown[]) => ({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] });

describe('#272 Gemini transcription: request', () => {
  it('sends the audio as base64 inlineData with its MIME type (no codecs parameter) and a transcription instruction', async () => {
    const { fetch, sent } = fakeFetch(answer([{ text: 'add a rectangle' }]));

    await createGeminiTranscriber({ fetch }).transcribe(audio);

    expect(sent).toHaveLength(1);
    const [{ model, method, body }] = sent;
    expect(model).toBe('gemini-2.5-flash');
    expect(method).toBe('generateContent');
    expect(body.contents).toHaveLength(1);
    expect(body.contents[0].role).toBe('user');
    const parts = body.contents[0].parts;
    expect(parts).toContainEqual({ inlineData: { mimeType: 'audio/webm', data: 'aGVsbG8=' } });
    const instruction = parts.find((p: { text?: string }) => typeof p.text === 'string')?.text ?? '';
    expect(instruction.toLowerCase()).toContain('transcribe');
    expect(body.tools).toBeUndefined();
  });
});

describe('#272 Gemini transcription: response', () => {
  it('returns the transcribed text, trimmed, joining text parts and skipping thoughts', async () => {
    const { fetch } = fakeFetch(answer([{ text: 'thinking…', thought: true }, { text: '  add a ' }, { text: 'rectangle\n' }]));

    await expect(createGeminiTranscriber({ fetch }).transcribe(audio)).resolves.toBe('add a rectangle');
  });

  it('returns an empty string when Gemini heard no speech', async () => {
    const { fetch } = fakeFetch({ candidates: [{ content: { role: 'model' }, finishReason: 'STOP' }] });

    await expect(createGeminiTranscriber({ fetch }).transcribe(audio)).resolves.toBe('');
  });

  it('throws a TranscriptionError when Gemini blocked the request', async () => {
    const { fetch } = fakeFetch({ promptFeedback: { blockReason: 'SAFETY' } });

    const error = await createGeminiTranscriber({ fetch }).transcribe(audio).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TranscriptionError);
  });

  it('passes proxy failures through as AiProxyError with their code', async () => {
    const { fetch } = fakeFetch({ error: { code: 'quota-exceeded', message: 'Slow down' } }, 429);

    const error = await createGeminiTranscriber({ fetch }).transcribe(audio).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiProxyError);
    expect((error as AiProxyError).code).toBe('quota-exceeded');
  });
});

/**
 * #305 — Image recognition service (spec #253): the Gemini recognizer sends the picture and the
 * requested kind with a JSON Schema through `/api/ai`, and reads the structured answer back.
 * Public seams: `createGeminiRecognizer({ fetch })` with fixed request / answer samples,
 * `parseRecognition`, `RECOGNITION_JSON_SCHEMA`.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  createGeminiRecognizer,
  GEMINI_RECOGNITION_MODEL_ID,
  NotADiagramError,
  parseRecognition,
  recognitionSchemaFor,
  RECOGNITION_SHAPES,
  UnreadableImageError,
} from '../src/ai/recognition/index.ts';
import { SHAPE_TYPES } from '../src/canvasTools/tools/createShape.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { ImageRefusedError } from '../src/ai/image/index.ts';
import { getRecognizer, installAiTestHook } from '../src/ai/aiServices.ts';

function fakeFetch(answer: unknown, status = 200) {
  const sent: Array<{ model: string; method: string; body: any }> = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe('/api/ai');
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(answer, { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, sent };
}

const textAnswer = (text: string, finishReason = 'STOP') => ({
  candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason }],
});

const SAMPLE = {
  kind: 'diagram',
  direction: 'LR',
  nodes: [
    { id: 'a', text: '開始', shape: 'pill' },
    { id: 'b', text: 'Check?', shape: 'diamond' },
  ],
  edges: [{ from: 'a', to: 'b', label: 'go', directed: true }],
};
const IMAGE = { mimeType: 'image/png', base64: 'AAAA' };

describe('#305 Gemini recognizer: request', () => {
  it('sends the picture, the asked kind and a JSON Schema to the recognition model', async () => {
    const { fetch, sent } = fakeFetch(textAnswer(JSON.stringify(SAMPLE)));

    await createGeminiRecognizer({ fetch }).recognize({ image: IMAGE, target: 'diagram' });

    const [{ model, method, body }] = sent;
    expect(model).toBe('gemini-3.5-flash');
    expect(model).toBe(GEMINI_RECOGNITION_MODEL_ID);
    expect(method).toBe('generateContent');
    const parts = body.contents[0].parts;
    expect(parts[0].text).toContain('flowchart');
    expect(parts[1]).toEqual({ inlineData: { mimeType: 'image/png', data: 'AAAA' } });
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toEqual(recognitionSchemaFor('diagram'));
    expect(body.generationConfig.maxOutputTokens).toBeUndefined();
  });

  it('the schema names every Shape outline a person can pick, plus "other", and covers frames, styles, positions and mind map fields', () => {
    const schema = recognitionSchemaFor('auto') as any;
    const node = schema.properties.nodes.items.properties;
    expect(node.shape.enum).toEqual([...SHAPE_TYPES, 'other']);
    expect([...RECOGNITION_SHAPES]).toEqual([...SHAPE_TYPES, 'other']);
    for (const field of ['x', 'y', 'w', 'h', 'fill', 'textColor', 'borderColor', 'borderWidth', 'borderStyle', 'parentId', 'order', 'groupId']) {
      expect(node).toHaveProperty(field);
    }
    expect(schema.properties.groups.items.properties).toHaveProperty('memberIds');
    expect(schema.properties.edges.items.properties).toHaveProperty('lineStyle');
    expect(schema.properties.kind.enum).toEqual(['diagram', 'mindmap', 'unknown']);
    expect((recognitionSchemaFor('diagram') as any).properties.kind.enum).toEqual(['diagram', 'unknown']);
  });

  it('asks for a mind map or lets the model pick, by the target', async () => {
    const texts = new Set<string>();
    for (const target of ['diagram', 'mindmap', 'auto'] as const) {
      const { fetch, sent } = fakeFetch(textAnswer(JSON.stringify(SAMPLE)));
      await createGeminiRecognizer({ fetch }).recognize({ image: IMAGE, target });
      texts.add(sent[0].body.contents[0].parts[0].text);
    }
    expect(texts.size).toBe(3);
  });
});

describe('#305 Gemini recognizer: answer', () => {
  it('parses the JSON text of the answer, skipping thought parts', async () => {
    const answer = { candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: JSON.stringify(SAMPLE) }] }, finishReason: 'STOP' }] };
    const result = await createGeminiRecognizer({ fetch: fakeFetch(answer).fetch }).recognize({ image: IMAGE, target: 'diagram' });
    expect(result.kind).toBe('diagram');
    expect(result.direction).toBe('LR');
    expect(result.nodes.map((n) => n.text)).toEqual(['開始', 'Check?']);
    expect(result.edges[0]).toMatchObject({ from: 'a', to: 'b', label: 'go', directed: true });
    expect(result.groups).toEqual([]);
  });

  it('text that is not JSON, or a cut-off answer, is "could not read"', async () => {
    await expect(createGeminiRecognizer({ fetch: fakeFetch(textAnswer('sorry')).fetch }).recognize({ image: IMAGE, target: 'diagram' })).rejects.toBeInstanceOf(UnreadableImageError);
    await expect(createGeminiRecognizer({ fetch: fakeFetch(textAnswer('{"kind":"dia', 'MAX_TOKENS')).fetch }).recognize({ image: IMAGE, target: 'diagram' })).rejects.toBeInstanceOf(UnreadableImageError);
  });

  it('a blocked request is a refusal; a proxy failure stays an AiProxyError', async () => {
    await expect(createGeminiRecognizer({ fetch: fakeFetch({ promptFeedback: { blockReason: 'SAFETY' } }).fetch }).recognize({ image: IMAGE, target: 'diagram' })).rejects.toBeInstanceOf(ImageRefusedError);
    const failing = fakeFetch({ error: { code: 'quota-exceeded', message: 'x' } }, 429);
    await expect(createGeminiRecognizer({ fetch: failing.fetch }).recognize({ image: IMAGE, target: 'diagram' })).rejects.toBeInstanceOf(AiProxyError);
  });

  it('a picture the model says is neither a flowchart nor a mind map is "not a diagram"', async () => {
    const unknown = textAnswer(JSON.stringify({ kind: 'unknown', nodes: [], edges: [] }));
    await expect(createGeminiRecognizer({ fetch: fakeFetch(unknown).fetch }).recognize({ image: IMAGE, target: 'diagram' })).rejects.toBeInstanceOf(NotADiagramError);
    const empty = textAnswer(JSON.stringify({ kind: 'diagram', nodes: [], edges: [] }));
    await expect(createGeminiRecognizer({ fetch: fakeFetch(empty).fetch }).recognize({ image: IMAGE, target: 'diagram' })).rejects.toBeInstanceOf(NotADiagramError);
  });
});

describe('#305 parseRecognition', () => {
  it('fixes what the model may get wrong: unknown shapes become "other", duplicate ids and broken items are dropped', () => {
    const parsed = parseRecognition(
      JSON.stringify({
        kind: 'diagram',
        nodes: [
          { id: 'a', text: 'A', shape: 'star' },
          { id: 'a', text: 'dup', shape: 'rectangle' },
          { text: 'no id' },
          { id: 'c', text: 'C', shape: 'rectangle', fill: '#ff0000', x: 2, y: -1, borderStyle: 'wavy' },
        ],
        edges: [{ from: 'a', to: 'c' }, { from: 'a' }],
      })
    );
    expect(parsed.nodes.map((n) => [n.id, n.shape])).toEqual([['a', 'other'], ['c', 'rectangle']]);
    expect(parsed.nodes[1]).toMatchObject({ fill: '#ff0000', x: 1, y: 0 });
    expect(parsed.nodes[1].borderStyle).toBeUndefined();
    expect(parsed.edges).toHaveLength(1);
    expect(parsed.edges[0].directed).toBe(true);
    expect(parsed.direction).toBe('TB');
  });
});

describe('#305 the recognizer service is injectable', () => {
  it('the page test hook replaces it and null goes back to Gemini', async () => {
    const target: any = {};
    installAiTestHook(target);
    const fake = { async recognize() { return parseRecognition(JSON.stringify(SAMPLE)); } };
    target.__CREATIVE_NEURO_AI__.setRecognizer(fake);
    expect(getRecognizer()).toBe(fake);
    target.__CREATIVE_NEURO_AI__.setRecognizer(null);
    expect(getRecognizer()).not.toBe(fake);
  });
});

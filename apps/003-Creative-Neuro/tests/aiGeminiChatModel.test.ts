/**
 * #271 — Gemini chat model (spec #249): the chat module's conversation and the canvas tool
 * definitions become a Gemini function-calling request through `/api/ai`, and Gemini's answer
 * becomes text / tool calls. Public seam: `createGeminiChatModel({ fetch })` with fixed samples.
 */
import { describe, it, expect, vi } from 'vitest';
import { createGeminiChatModel } from '../src/ai/gemini/geminiChatModel.ts';
import { AiProxyError } from '../src/ai/aiProxyClient.ts';
import { ChatModelResponseError, GEMINI_CHAT_MODEL_ID, type ChatModelRequest } from '../src/ai/chat/index.ts';
import type { CanvasToolDefinition, PageSummary } from '../src/canvasTools/index.ts';

const canvas: PageSummary = {
  page: { id: 'p1', name: 'Page 1' },
  objects: [{ id: 'n1', type: 'shape', shape: 'rectangle', text: 'Login', x: 0, y: 0, width: 160, height: 80, selected: true }],
  connectors: [],
  logicalGroups: [],
};

const createShape: CanvasToolDefinition = {
  name: 'create_shape',
  description: 'Create a Shape.',
  parameters: { type: 'object', properties: { text: { type: 'string', description: 'Label' } }, required: ['text'] },
};

function request(overrides: Partial<ChatModelRequest> = {}): ChatModelRequest {
  return {
    system: 'You are the Creative-Neuro assistant.',
    canvas,
    conversation: [{ role: 'user', text: 'add a rectangle that says Start' }],
    tools: [createShape],
    ...overrides,
  };
}

function geminiAnswer(parts: unknown[]) {
  return { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] };
}

/** A fetch that answers with `answer` and records the proxy request bodies it was sent. */
function fakeFetch(answer: unknown, status = 200) {
  const sent: Array<{ model: string; method: string; body: any }> = [];
  const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return Response.json(answer, { status });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, sent };
}

describe('#271 Gemini chat model: request', () => {
  it('sends the conversation, the system prompt with the canvas summary, and the tools as function declarations', async () => {
    const { fetch, sent } = fakeFetch(geminiAnswer([{ text: 'Hi' }]));

    await createGeminiChatModel({ fetch }).generate(request());

    expect(sent).toHaveLength(1);
    const [{ model, method, body }] = sent;
    expect(model).toBe(GEMINI_CHAT_MODEL_ID);
    expect(method).toBe('generateContent');
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'add a rectangle that says Start' }] }]);
    expect(body.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'create_shape',
            description: 'Create a Shape.',
            parameters: { type: 'object', properties: { text: { type: 'string', description: 'Label' } }, required: ['text'] },
          },
        ],
      },
    ]);
    const system = body.systemInstruction.parts.map((p: { text: string }) => p.text).join('\n');
    expect(system).toContain('You are the Creative-Neuro assistant.');
    expect(system).toContain('"text":"Login"');
    expect(system).toContain('"selected":true');
  });
});

describe('#271 Gemini chat model: tool calls and results', () => {
  const callContent = {
    role: 'model',
    parts: [
      { text: 'Adding it.' },
      { functionCall: { id: 'call-1', name: 'create_shape', args: { text: 'Start' } }, thoughtSignature: 'sig-abc' },
    ],
  };

  it('reads function calls (with their ids) and the text that comes with them', async () => {
    const { fetch } = fakeFetch({ candidates: [{ content: callContent, finishReason: 'STOP' }] });

    const reply = await createGeminiChatModel({ fetch }).generate(request());

    expect(reply.text).toBe('Adding it.');
    expect(reply.toolCalls).toEqual([{ id: 'call-1', name: 'create_shape', args: { text: 'Start' } }]);
  });

  it('ignores thought summaries in the reply text', async () => {
    const { fetch } = fakeFetch(geminiAnswer([{ text: 'Let me think…', thought: true }, { text: 'Done.' }]));

    const reply = await createGeminiChatModel({ fetch }).generate(request());

    expect(reply).toMatchObject({ text: 'Done.', toolCalls: [] });
  });

  it('sends the model turn back exactly as Gemini gave it, followed by the tool results as function responses', async () => {
    const first = fakeFetch({ candidates: [{ content: callContent, finishReason: 'STOP' }] });
    const reply = await createGeminiChatModel({ fetch: first.fetch }).generate(request());
    const { fetch, sent } = fakeFetch(geminiAnswer([{ text: 'Done.' }]));

    await createGeminiChatModel({ fetch }).generate(
      request({
        conversation: [
          { role: 'user', text: 'add Start' },
          { role: 'model', ...reply },
          { role: 'tool', results: [{ id: 'call-1', name: 'create_shape', response: { status: 'ok', result: { id: 'n9' } } }] },
        ],
      }),
    );

    expect(sent[0].body.contents).toEqual([
      { role: 'user', parts: [{ text: 'add Start' }] },
      callContent,
      {
        role: 'user',
        parts: [{ functionResponse: { id: 'call-1', name: 'create_shape', response: { status: 'ok', result: { id: 'n9' } } } }],
      },
    ]);
  });

  it('rebuilds a model turn that has no Gemini copy from its text and tool calls', async () => {
    const { fetch, sent } = fakeFetch(geminiAnswer([{ text: 'ok' }]));

    await createGeminiChatModel({ fetch }).generate(
      request({
        conversation: [
          { role: 'user', text: 'go' },
          { role: 'model', text: 'Working.', toolCalls: [{ name: 'create_shape', args: { text: 'A' } }] },
          { role: 'tool', results: [{ name: 'create_shape', response: { status: 'ok' } }] },
          { role: 'user', text: 'and another' },
        ],
      }),
    );

    expect(sent[0].body.contents).toEqual([
      { role: 'user', parts: [{ text: 'go' }] },
      { role: 'model', parts: [{ text: 'Working.' }, { functionCall: { name: 'create_shape', args: { text: 'A' } } }] },
      // Gemini wants alternating roles: the tool results and the next user text share one user turn.
      {
        role: 'user',
        parts: [{ functionResponse: { name: 'create_shape', response: { status: 'ok' } } }, { text: 'and another' }],
      },
    ]);
  });
});

describe('#271 Gemini chat model: errors', () => {
  it('passes AI proxy errors through with their code (e.g. quota used up)', async () => {
    const { fetch } = fakeFetch({ error: { code: 'quota-exceeded', message: 'Quota exceeded', upstreamStatus: 429 } }, 429);

    const error = await createGeminiChatModel({ fetch }).generate(request()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AiProxyError);
    expect(error).toMatchObject({ code: 'quota-exceeded', upstreamStatus: 429 });
  });

  it('reports a blocked prompt as a model response error', async () => {
    const { fetch } = fakeFetch({ promptFeedback: { blockReason: 'SAFETY' } });

    const error = await createGeminiChatModel({ fetch }).generate(request()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ChatModelResponseError);
    expect((error as Error).message).toContain('SAFETY');
  });

  it('reports an answer with neither text nor tool calls as a model response error', async () => {
    const { fetch } = fakeFetch({ candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'MAX_TOKENS' }] });

    const error = await createGeminiChatModel({ fetch }).generate(request()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ChatModelResponseError);
    expect((error as Error).message).toContain('MAX_TOKENS');
  });

  it('lets a stop (abort) through as an AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetch = vi.fn(async () => {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }) as unknown as typeof globalThis.fetch;

    const error = await createGeminiChatModel({ fetch }).generate(request(), { signal: controller.signal }).catch((e: unknown) => e);

    expect((error as Error).name).toBe('AbortError');
  });
});

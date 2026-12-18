/**
 * The Gemini chat model (spec #249): the only `ChatModel` implementation. Converts the chat
 * module's conversation and the canvas tool definitions to Gemini function calling, sends it
 * through the AI proxy `/api/ai` (the browser never holds the Key), and reads Gemini's answer
 * back as text and tool calls.
 * Path: src/ai/gemini/geminiChatModel.ts
 */
import { requestAi } from '../aiProxyClient.ts';
import { GEMINI_CHAT_MODEL_ID } from '../chat/aiChatConfig.ts';
import { ChatModelResponseError } from '../chat/errors.ts';
import type { ChatModel, ChatModelReply, ChatModelRequest, ConversationEntry } from '../chat/types.ts';
import type { CanvasToolDefinition } from '../../canvasTools/index.ts';

export interface GeminiChatModelOptions {
  /** Replaces the network call (tests). */
  fetch?: typeof fetch;
  /** Default `GEMINI_CHAT_MODEL_ID`. */
  modelId?: string;
}

export function createGeminiChatModel(options: GeminiChatModelOptions = {}): ChatModel {
  const model = options.modelId ?? GEMINI_CHAT_MODEL_ID;
  return {
    async generate(request, { signal } = {}) {
      const answer = await requestAi(
        { model, method: 'generateContent', body: toGeminiBody(request) },
        { fetch: options.fetch, signal },
      );
      return fromGeminiAnswer(answer);
    },
  };
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  [other: string]: unknown;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

function toGeminiBody(request: ChatModelRequest) {
  return {
    systemInstruction: {
      parts: [
        { text: request.system },
        { text: `Current Page (read just now):\n${JSON.stringify(request.canvas)}` },
      ],
    },
    contents: toContents(request.conversation),
    tools: [{ functionDeclarations: request.tools.map(toFunctionDeclaration) }],
  };
}

function toFunctionDeclaration(tool: CanvasToolDefinition) {
  const { name, description, parameters } = tool;
  // Gemini rejects an OBJECT schema without properties: a tool without arguments has no `parameters`.
  return Object.keys(parameters.properties).length === 0 ? { name, description } : { name, description, parameters };
}

function toContents(conversation: readonly ConversationEntry[]): GeminiContent[] {
  const contents: GeminiContent[] = [];
  const push = (role: GeminiContent['role'], parts: GeminiPart[]) => {
    const last = contents[contents.length - 1];
    // Gemini wants user and model turns to alternate: merge neighbours of the same role.
    if (last?.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  };
  for (const entry of conversation) {
    if (entry.role === 'user') push('user', [{ text: entry.text }, ...(entry.context ? [{ text: entry.context }] : [])]);
    else if (entry.role === 'tool') {
      push(
        'user',
        entry.results.map(({ id, name, response }) => ({
          functionResponse: id === undefined ? { name, response } : { id, name, response },
        })),
      );
    } else if (isGeminiContent(entry.providerContent)) {
      // Replay Gemini's own turn: it may carry thought signatures that must come back unchanged.
      push('model', structuredClone(entry.providerContent.parts));
    } else {
      push('model', [
        ...(entry.text ? [{ text: entry.text }] : []),
        ...entry.toolCalls.map(({ id, name, args }) => ({
          functionCall: id === undefined ? { name, args: args ?? {} } : { id, name, args: args ?? {} },
        })),
      ]);
    }
  }
  return contents;
}

function isGeminiContent(value: unknown): value is GeminiContent {
  return Array.isArray((value as GeminiContent | undefined)?.parts);
}

interface GeminiAnswer {
  candidates?: Array<{ content?: GeminiContent; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
}

function fromGeminiAnswer(answer: unknown): ChatModelReply {
  const { candidates, promptFeedback } = (answer ?? {}) as GeminiAnswer;
  if (promptFeedback?.blockReason) {
    throw new ChatModelResponseError(`Gemini blocked the request (${promptFeedback.blockReason}).`);
  }
  const candidate = candidates?.[0];
  const content = candidate?.content;
  const parts = content?.parts ?? [];
  const text = parts
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('');
  const toolCalls = parts.flatMap(({ functionCall: call }) =>
    call ? [call.id === undefined ? { name: call.name, args: call.args ?? {} } : { id: call.id, name: call.name, args: call.args ?? {} }] : [],
  );
  if (!text && toolCalls.length === 0) {
    throw new ChatModelResponseError(`Gemini answered with no text and no tool calls (finishReason: ${candidate?.finishReason ?? 'none'}).`);
  }
  return { text: text || undefined, toolCalls, providerContent: content };
}

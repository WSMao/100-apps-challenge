/**
 * AI chat (spec #249): the chat module behind the AI chat panel.
 * Path: src/ai/chat/index.ts
 *
 * - `runChatResponse(input)`: send one message → reports status / text / tool batches → ends
 *   (`ChatResponseResult.end`). Stop with `input.signal`.
 * - `ChatModel`: the injected model (Gemini: `createGeminiChatModel`).
 * - `aiChatConfig.ts`: model ID, step limit and brainstorming defaults. `systemPrompt.ts`: the system prompt.
 */
export * from './types.ts';
export { ChatModelResponseError } from './errors.ts';
export { runChatResponse, type RunChatResponseInput } from './runChatResponse.ts';
export {
  GEMINI_CHAT_MODEL_ID,
  MAX_MODEL_CALLS_PER_RESPONSE,
  BRAINSTORM_DEFAULT_LEVELS,
  BRAINSTORM_DEFAULT_IDEAS,
} from './aiChatConfig.ts';
export { SYSTEM_PROMPT } from './systemPrompt.ts';
export { responseChanges, lockRefusals, type CanvasChanges, type ChangedObject } from './canvasChanges.ts';
export {
  createChatSession,
  type ChatSession,
  type ChatSessionOptions,
  type ChatSessionState,
  type ChatMessage,
  type UserChatMessage,
  type AssistantChatMessage,
} from './chatSession.ts';
export { type ResponseUndoState } from './responseUndo.ts';

/**
 * The AI services the app uses, and the page test hook that replaces them (spec #249).
 * Path: src/ai/aiServices.ts
 *
 * - `getChatModel()`: the model the AI chat calls. Gemini through `/api/ai`, unless replaced.
 * - `installAiTestHook(window)`: exposes `window.__CREATIVE_NEURO_AI__` so E2E steps can inject
 *   fakes (the E2E build has no `/api/ai`):
 *     window.__CREATIVE_NEURO_AI__.setModel({ async generate(request) { return { text, toolCalls } } })
 *     window.__CREATIVE_NEURO_AI__.setModel(null) // back to Gemini
 *   To add a fake (e.g. the voice transcriber, #272): add a getter here and a setter to the hook.
 */
import type { ChatModel } from './chat/types.ts';
import { createGeminiChatModel } from './gemini/geminiChatModel.ts';

let injectedModel: ChatModel | null = null;
let geminiModel: ChatModel | null = null;

export function getChatModel(): ChatModel {
  return injectedModel ?? (geminiModel ??= createGeminiChatModel());
}

export interface AiTestHook {
  /** Replaces the chat model; `null` goes back to Gemini. */
  setModel(model: ChatModel | null): void;
}

declare global {
  interface Window {
    __CREATIVE_NEURO_AI__?: AiTestHook;
  }
}

export function installAiTestHook(target: Window): void {
  target.__CREATIVE_NEURO_AI__ = {
    setModel(model) {
      injectedModel = model ?? null;
    },
  };
}

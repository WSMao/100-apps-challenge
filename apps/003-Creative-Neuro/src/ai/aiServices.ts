/**
 * The AI services the app uses, and the page test hook that replaces them (spec #249).
 * Path: src/ai/aiServices.ts
 *
 * - `getChatModel()`: the model the AI chat calls. Gemini through `/api/ai`, unless replaced.
 * - `installAiTestHook(window)`: exposes `window.__CREATIVE_NEURO_AI__` so E2E steps can inject
 *   fakes (the E2E build has no `/api/ai`). Installed only in development and in the E2E build
 *   (`vite build --mode e2e`, see src/main.tsx); a normal production build has no hook:
 *     window.__CREATIVE_NEURO_AI__.setModel({ async generate(request) { return { text, toolCalls } } })
 *     window.__CREATIVE_NEURO_AI__.setModel(null) // back to Gemini
 *     window.__CREATIVE_NEURO_AI__.setTranscriber({ async transcribe(audio) { return 'text' } }) // #272
 *     window.__CREATIVE_NEURO_AI__.setTranscriber(null) // back to Gemini
 * - `getTranscriber()`: what turns voice input into text. Gemini through `/api/ai`, unless replaced.
 *   To add a fake: add a getter here and a setter to the hook.
 */
import type { ChatModel } from './chat/types.ts';
import { createGeminiChatModel } from './gemini/geminiChatModel.ts';
import type { Transcriber } from './voice/types.ts';
import { createGeminiTranscriber } from './voice/geminiTranscriber.ts';

let injectedModel: ChatModel | null = null;
let geminiModel: ChatModel | null = null;

export function getChatModel(): ChatModel {
  return injectedModel ?? (geminiModel ??= createGeminiChatModel());
}

let injectedTranscriber: Transcriber | null = null;
let geminiTranscriber: Transcriber | null = null;

export function getTranscriber(): Transcriber {
  return injectedTranscriber ?? (geminiTranscriber ??= createGeminiTranscriber());
}

export interface AiTestHook {
  /** Replaces the chat model; `null` goes back to Gemini. */
  setModel(model: ChatModel | null): void;
  /** Replaces the voice input transcriber; `null` goes back to Gemini. */
  setTranscriber(transcriber: Transcriber | null): void;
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
    setTranscriber(transcriber) {
      injectedTranscriber = transcriber ?? null;
    },
  };
}

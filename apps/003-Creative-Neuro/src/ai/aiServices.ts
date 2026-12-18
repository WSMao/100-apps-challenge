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
 * - `getImageService()`: what generates and edits images (#292). Gemini through `/api/ai`, unless replaced:
 *     window.__CREATIVE_NEURO_AI__.setImageService({ async generate(request) { return { mimeType, base64 } }, async edit() {…} })
 *     window.__CREATIVE_NEURO_AI__.setImageService(null) // back to Gemini
 * - `getRecognizer()`: what reads a picture of a flowchart / mind map into structured data (#305). Gemini through `/api/ai`, unless replaced:
 *     window.__CREATIVE_NEURO_AI__.setRecognizer({ async recognize(request) { return { kind, direction, nodes, edges, groups } } })
 *     window.__CREATIVE_NEURO_AI__.setRecognizer(null) // back to Gemini
 *   To add a fake: add a getter here and a setter to the hook.
 */
import type { ChatModel } from './chat/types.ts';
import { createGeminiChatModel } from './gemini/geminiChatModel.ts';
import type { Transcriber } from './voice/types.ts';
import { createGeminiTranscriber } from './voice/geminiTranscriber.ts';
import type { ImageService } from './image/types.ts';
import { createGeminiImageService } from './image/geminiImageService.ts';
import type { ImageRecognizer } from './recognition/types.ts';
import { createGeminiRecognizer } from './recognition/geminiRecognizer.ts';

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

// #292 image service
let injectedImageService: ImageService | null = null;
let geminiImageService: ImageService | null = null;

export function getImageService(): ImageService {
  return injectedImageService ?? (geminiImageService ??= createGeminiImageService());
}

// #305 image recognition (spec #253)
let injectedRecognizer: ImageRecognizer | null = null;
let geminiRecognizer: ImageRecognizer | null = null;

export function getRecognizer(): ImageRecognizer {
  return injectedRecognizer ?? (geminiRecognizer ??= createGeminiRecognizer());
}

export interface AiTestHook {
  /** Replaces the chat model; `null` goes back to Gemini. */
  setModel(model: ChatModel | null): void;
  /** Replaces the voice input transcriber; `null` goes back to Gemini. */
  setTranscriber(transcriber: Transcriber | null): void;
  /** Replaces the image service (#292); `null` goes back to Gemini. */
  setImageService(service: ImageService | null): void;
  /** Replaces the image recognizer (#305); `null` goes back to Gemini. */
  setRecognizer(recognizer: ImageRecognizer | null): void;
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
    setImageService(service) {
      injectedImageService = service ?? null;
    },
    setRecognizer(recognizer) {
      injectedRecognizer = recognizer ?? null;
    },
  };
}

/**
 * AI chat voice input (spec #249, #272): hold the microphone button, speak, release → the speech
 * is transcribed by Gemini through `/api/ai` and sent as a normal chat message.
 * Path: src/ai/voice/index.ts
 *
 * - `createVoiceInput()`: hold-to-talk state (idle / starting / recording / transcribing + notice).
 * - `createBrowserMicrophone()`: the `Microphone` (getUserMedia + MediaRecorder).
 * - `createGeminiTranscriber()`: the `Transcriber` (replaceable through `aiServices.ts`).
 * - `voiceConfig.ts`: model, prompt, shortest recording, audio formats.
 */
export * from './types.ts';
export { createGeminiTranscriber, type GeminiTranscriberOptions } from './geminiTranscriber.ts';
export { GEMINI_TRANSCRIPTION_MODEL_ID, MIN_RECORDING_MS } from './voiceConfig.ts';
export {
  createVoiceInput,
  type VoiceInput,
  type VoiceInputOptions,
  type VoiceInputState,
  type VoiceNotice,
} from './voiceInput.ts';
export { createBrowserMicrophone, type BrowserMicrophoneApis } from './browserMicrophone.ts';

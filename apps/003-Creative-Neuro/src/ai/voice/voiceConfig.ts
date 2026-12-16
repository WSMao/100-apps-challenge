/**
 * AI chat voice input settings, in one place (spec #249, #272).
 * Path: src/ai/voice/voiceConfig.ts
 */
import { GEMINI_CHAT_MODEL_ID } from '../chat/aiChatConfig.ts';

/** The Gemini model that transcribes speech (the chat model: it accepts audio). */
export const GEMINI_TRANSCRIPTION_MODEL_ID = GEMINI_CHAT_MODEL_ID;

/** What Gemini is told to do with the audio. */
export const TRANSCRIPTION_PROMPT =
  'Transcribe this audio recording verbatim, in the language that is spoken. ' +
  'Reply with the transcribed text only: no quotes, labels, translation or comments. ' +
  'If there is no speech, reply with nothing.';

/** A press shorter than this is a tap, not speech: nothing is sent. */
export const MIN_RECORDING_MS = 400;

/** Recording formats to ask the browser for, best first (each a format Gemini reads). */
export const PREFERRED_AUDIO_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'] as const;

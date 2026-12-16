/**
 * Gemini transcription (spec #249, #272): sends recorded audio as `inlineData` in a
 * `generateContent` request through the AI proxy `/api/ai` and reads the answer back as text.
 * Path: src/ai/voice/geminiTranscriber.ts
 */
import { requestAi } from '../aiProxyClient.ts';
import { GEMINI_TRANSCRIPTION_MODEL_ID, TRANSCRIPTION_PROMPT } from './voiceConfig.ts';
import { TranscriptionError, type Transcriber } from './types.ts';

export interface GeminiTranscriberOptions {
  /** Replaces the network call (tests). */
  fetch?: typeof fetch;
  /** Default `GEMINI_TRANSCRIPTION_MODEL_ID`. */
  modelId?: string;
}

export function createGeminiTranscriber(options: GeminiTranscriberOptions = {}): Transcriber {
  const model = options.modelId ?? GEMINI_TRANSCRIPTION_MODEL_ID;
  return {
    async transcribe(audio, { signal } = {}) {
      const body = {
        contents: [
          {
            role: 'user',
            parts: [
              { text: TRANSCRIPTION_PROMPT },
              { inlineData: { mimeType: baseMimeType(audio.type), data: await toBase64(audio) } },
            ],
          },
        ],
        // Transcription needs no reasoning: skip "thinking" to answer sooner.
        generationConfig: { thinkingConfig: { thinkingBudget: 0 } },
      };
      const answer = await requestAi({ model, method: 'generateContent', body }, { fetch: options.fetch, signal });
      return fromGeminiAnswer(answer);
    },
  };
}

/** `audio/webm;codecs=opus` → `audio/webm` (Gemini wants a bare MIME type). */
function baseMimeType(type: string): string {
  return type.split(';')[0].trim() || 'audio/webm';
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

interface GeminiAnswer {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  promptFeedback?: { blockReason?: string };
}

function fromGeminiAnswer(answer: unknown): string {
  const { candidates, promptFeedback } = (answer ?? {}) as GeminiAnswer;
  if (promptFeedback?.blockReason) {
    throw new TranscriptionError(`Gemini blocked the transcription (${promptFeedback.blockReason}).`);
  }
  const parts = candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('')
    .trim();
}

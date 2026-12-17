/**
 * Gemini image recognizer (spec #253, #305): a `generateContent` request with the picture and a JSON Schema
 * through the AI proxy `/api/ai`; the answer's text is the structured result.
 * Path: src/ai/recognition/geminiRecognizer.ts
 *
 * The Key stays on the server (the proxy adds it); nothing here sees or logs it.
 * The schema goes in `generationConfig.responseJsonSchema`. If a live call is ever rejected for it, the
 * fallback is `responseSchema` with UPPERCASE types (the OpenAPI subset).
 */
import { requestAi } from '../aiProxyClient.ts';
import { ImageRefusedError } from '../image/types.ts';
import { GEMINI_RECOGNITION_MODEL_ID, recognitionPrompt } from './recognitionConfig.ts';
import { parseRecognition, recognitionSchemaFor } from './recognitionSchema.ts';
import { NotADiagramError, UnreadableImageError, type ImageRecognition, type ImageRecognizer } from './types.ts';

export interface GeminiRecognizerOptions {
  /** Replaces the network call (tests). */
  fetch?: typeof fetch;
  /** Default `GEMINI_RECOGNITION_MODEL_ID`. */
  modelId?: string;
}

interface GeminiAnswer {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  promptFeedback?: { blockReason?: string };
}

export function createGeminiRecognizer(options: GeminiRecognizerOptions = {}): ImageRecognizer {
  const model = options.modelId ?? GEMINI_RECOGNITION_MODEL_ID;
  return {
    async recognize({ image, target }, { signal } = {}) {
      const body = {
        contents: [
          {
            role: 'user',
            parts: [{ text: recognitionPrompt(target) }, { inlineData: { mimeType: image.mimeType, data: image.base64 } }],
          },
        ],
        // No `maxOutputTokens`: a big diagram needs room, and a cut-off answer is reported below.
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: recognitionSchemaFor(target) },
      };
      const answer = await requestAi({ model, method: 'generateContent', body }, { fetch: options.fetch, signal });
      const recognition = fromGeminiAnswer(answer);
      if (recognition.kind === 'unknown' || recognition.nodes.length === 0) throw new NotADiagramError();
      return recognition;
    },
  };
}

function fromGeminiAnswer(answer: unknown): ImageRecognition {
  const { candidates, promptFeedback } = (answer ?? {}) as GeminiAnswer;
  if (promptFeedback?.blockReason) {
    throw new ImageRefusedError(`Gemini blocked the recognition request (${promptFeedback.blockReason}).`, promptFeedback.blockReason);
  }
  const candidate = candidates?.[0];
  const reason = candidate?.finishReason;
  if (reason && reason !== 'STOP') {
    if (reason === 'MAX_TOKENS') throw new UnreadableImageError('The recognition answer was cut off.');
    throw new ImageRefusedError(`Gemini stopped the recognition (${reason}).`, reason);
  }
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('')
    .trim();
  if (!text) throw new UnreadableImageError('The recognition answer is empty.');
  return parseRecognition(text);
}

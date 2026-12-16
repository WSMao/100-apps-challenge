/**
 * Gemini image service (spec #252, #292): generates (and edits, #289) images with a `generateContent`
 * request through the AI proxy `/api/ai`, and reads the image back from the answer's `inlineData` part.
 * Path: src/ai/image/geminiImageService.ts
 *
 * The Key stays on the server (the proxy adds it); nothing here sees or logs it.
 */
import { requestAi } from '../aiProxyClient.ts';
import { GEMINI_IMAGE_MODEL_ID, GEMINI_IMAGE_SIZE, imageGenerationPrompt } from './imageConfig.ts';
import { imageSizeFromBase64 } from './imageSize.ts';
import { ImageRefusedError, type GeneratedImage, type ImageService } from './types.ts';

export interface GeminiImageServiceOptions {
  /** Replaces the network call (tests). */
  fetch?: typeof fetch;
  /** Default `GEMINI_IMAGE_MODEL_ID`. */
  modelId?: string;
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

export function createGeminiImageService(options: GeminiImageServiceOptions = {}): ImageService {
  const model = options.modelId ?? GEMINI_IMAGE_MODEL_ID;

  async function ask(parts: Part[], imageConfig: Record<string, unknown>, signal?: AbortSignal): Promise<GeneratedImage> {
    const body = {
      contents: [{ role: 'user', parts }],
      // No `maxOutputTokens`: the image models do not support it.
      generationConfig: { responseModalities: ['IMAGE'], imageConfig },
    };
    const answer = await requestAi({ model, method: 'generateContent', body }, { fetch: options.fetch, signal });
    return fromGeminiAnswer(answer);
  }

  return {
    generate(request, { signal } = {}) {
      return ask(
        [{ text: imageGenerationPrompt(request.prompt, request.style) }],
        {
          aspectRatio: request.aspectRatio,
          imageSize: GEMINI_IMAGE_SIZE,
          // #285: only nano-banana-3 on v1beta; the answer is an RGBA PNG.
          ...(request.transparent ? { background: 'TRANSPARENT' } : {}),
        },
        signal
      );
    },
    edit(request, { signal } = {}) {
      return ask(
        [{ text: request.instruction.trim() }, { inlineData: { mimeType: request.image.mimeType, data: request.image.base64 } }],
        { imageSize: GEMINI_IMAGE_SIZE, ...(request.transparent ? { background: 'TRANSPARENT' } : {}) },
        signal
      );
    },
  };
}

interface GeminiAnswer {
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string; thought?: boolean; inlineData?: { mimeType?: string; data?: string } }> };
  }>;
  promptFeedback?: { blockReason?: string };
}

function fromGeminiAnswer(answer: unknown): GeneratedImage {
  const { candidates, promptFeedback } = (answer ?? {}) as GeminiAnswer;
  if (promptFeedback?.blockReason) {
    throw new ImageRefusedError(`Gemini blocked the image request (${promptFeedback.blockReason}).`, promptFeedback.blockReason);
  }
  const candidate = candidates?.[0];
  const image = (candidate?.content?.parts ?? []).find((part) => !part.thought && typeof part.inlineData?.data === 'string' && part.inlineData.data.length > 0)?.inlineData;
  if (!image?.data) {
    const reason = candidate?.finishReason && candidate.finishReason !== 'STOP' ? candidate.finishReason : undefined;
    throw new ImageRefusedError(`Gemini returned no image${reason ? ` (${reason})` : ''}.`, reason ?? 'NO_IMAGE');
  }
  const mimeType = image.mimeType || 'image/png';
  return { mimeType, base64: image.data, ...imageSizeFromBase64(image.data) };
}

/**
 * The image service (spec #252, #292): what turns a description (and, for editing, an image) into an image.
 * Path: src/ai/image/types.ts
 *
 * The app gets one with `getImageService()` (src/ai/aiServices.ts): Gemini through `/api/ai`, or a fake
 * that tests inject. Nothing here knows about the canvas; see src/aiImages/ for putting results on a Page.
 */

/** The shapes a generated image can have (the generate dialog offers each). */
export type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3';

/** The looks a generated image can have; each becomes words in the prompt (`imageConfig.ts`). */
export type ImageStyle = 'photo' | 'illustration' | 'flat-icon' | 'hand-drawn' | 'line-art';

/**
 * Everything an image was generated from. Stored as is on the generated `Image` (`data.aiImage`), so
 * "regenerate" (#288) can ask again with the same description and settings.
 */
export interface ImageGenerationRequest {
  /** The user's description of the image. */
  prompt: string;
  aspectRatio: ImageAspectRatio;
  style: ImageStyle;
  /** A transparent background (#285). Absent or false: the model's normal background. */
  transparent?: boolean;
}

/** An image to change and what to change (#289). */
export interface ImageEditRequest {
  image: { mimeType: string; base64: string };
  /** What to change, in the user's words. */
  instruction: string;
  /** The source picture is transparent: ask for a transparent result too. */
  transparent?: boolean;
}

/** The image a service returns. */
export interface GeneratedImage {
  /** e.g. `image/png`. */
  mimeType: string;
  /** The image bytes, base64 (no `data:` prefix). */
  base64: string;
  /** Natural size in px, when known. */
  width?: number;
  height?: number;
}

export interface ImageServiceCallOptions {
  /** Aborting rejects with the platform `AbortError` (check with `isAbortError`). */
  signal?: AbortSignal;
}

/**
 * Turns words into an image. Failures: `AiProxyError` (Key, quota, network; see `aiProxyContract.ts`),
 * `ImageRefusedError` (the model refused or returned no image), or an `AbortError`.
 */
export interface ImageService {
  /** Description + settings → image. */
  generate(request: ImageGenerationRequest, options?: ImageServiceCallOptions): Promise<GeneratedImage>;
  /** Image + instruction → changed image (#289). */
  edit(request: ImageEditRequest, options?: ImageServiceCallOptions): Promise<GeneratedImage>;
}

/** The model refused the request or gave no image (safety block, recitation, no image part). */
export class ImageRefusedError extends Error {
  /** Gemini's block or finish reason, when it gave one (for logs; not shown to the user). */
  readonly reason?: string;

  constructor(message: string, reason?: string) {
    super(message);
    this.name = 'ImageRefusedError';
    this.reason = reason;
  }
}

/**
 * AI image settings, in one place (spec #252, #292).
 * Path: src/ai/image/imageConfig.ts
 */
import type { ImageAspectRatio, ImageStyle } from './types.ts';

/**
 * The Gemini model that generates and edits images (Nano Banana 3: recommended for new projects, and the
 * only one with a native transparent background). Checked 2026-12-16.
 */
export const GEMINI_IMAGE_MODEL_ID = 'gemini-nano-banana-3';

/** Gemini's output size. 1K keeps the base64 that goes through `/api/ai` small (about 1–2 MB). */
export const GEMINI_IMAGE_SIZE = '1K';

/** The aspect ratios the generate dialog offers, in order. */
export const IMAGE_ASPECT_RATIOS: readonly ImageAspectRatio[] = ['1:1', '16:9', '9:16', '4:3'];

/** The styles the generate dialog offers, in order. */
export const IMAGE_STYLES: readonly ImageStyle[] = ['photo', 'illustration', 'flat-icon', 'hand-drawn', 'line-art'];

export const DEFAULT_IMAGE_ASPECT_RATIO: ImageAspectRatio = '1:1';
export const DEFAULT_IMAGE_STYLE: ImageStyle = 'illustration';

/**
 * How each style is described to the model (there is no style field in the API). Google's advice: describe
 * the look in sentences, with photography terms for photos.
 */
export const IMAGE_STYLE_PROMPTS: Readonly<Record<ImageStyle, string>> = {
  photo: 'A photorealistic photograph, natural lighting, sharp focus, shot on a professional camera.',
  illustration: 'A colorful digital illustration with soft shading and a clean, polished finish.',
  'flat-icon': 'A flat icon: simple geometric shapes, bold clean outlines, a few solid colors, no gradients or text, centered on a plain background.',
  'hand-drawn': 'A hand-drawn sketch with pencil and marker strokes, slightly imperfect lines and a warm, informal feel.',
  'line-art': 'Black line art on a white background: clean even strokes, no shading or color fill.',
};

/** The text the model gets for a description in a style. */
export function imageGenerationPrompt(prompt: string, style: ImageStyle): string {
  return `${IMAGE_STYLE_PROMPTS[style]}\nSubject: ${prompt.trim()}`;
}

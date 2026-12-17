/**
 * AI image service (spec #252): types, settings and the Gemini implementation.
 * Path: src/ai/image/index.ts
 */
export * from './types.ts';
export * from './imageConfig.ts';
export { imageSizeFromBase64 } from './imageSize.ts';
export { createGeminiImageService, type GeminiImageServiceOptions } from './geminiImageService.ts';

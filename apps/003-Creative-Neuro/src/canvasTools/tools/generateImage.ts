/**
 * Canvas Tools - generate_image (an Image the AI generates from a description; #287)
 * Path: src/canvasTools/tools/generateImage.ts
 *
 * Generating is async and batches are synchronous, so the caller makes the image first
 * (`prepareGeneratedImages`, src/aiImages/) and passes it as `ExecuteOptions.preparedImages`; this tool
 * takes the next one and places it like `create_image`, recording what it was generated from as
 * `data.aiImage`. The manual counterpart is the generate dialog (toolbar button, #292), which offers
 * the same ratios and styles.
 */
import { IMAGE_ASPECT_RATIOS, IMAGE_STYLES, DEFAULT_IMAGE_ASPECT_RATIO, DEFAULT_IMAGE_STYLE } from '../../ai/image/imageConfig.ts';
import type { ImageGenerationRequest } from '../../ai/image/types.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { positionProperties } from '../placement.ts';
import { createImageTool } from './createImage.ts';

export interface GenerateImageArgs {
  prompt: string;
  aspectRatio?: ImageGenerationRequest['aspectRatio'];
  style?: ImageGenerationRequest['style'];
  transparent?: boolean;
  x?: number;
  y?: number;
}

/** What `generate_image` args ask the image service for (defaults as the generate dialog's). */
export function generationRequestFromArgs(args: GenerateImageArgs): ImageGenerationRequest {
  return {
    prompt: args.prompt.trim(),
    aspectRatio: args.aspectRatio ?? DEFAULT_IMAGE_ASPECT_RATIO,
    style: args.style ?? DEFAULT_IMAGE_STYLE,
    transparent: args.transparent ?? false,
  };
}

export const generateImageTool: CanvasTool<GenerateImageArgs> = {
  definition: {
    name: 'generate_image',
    description:
      'Generate an image with AI from a description and put it on the current Page as an Image; returns its id. ' +
      'It can take up to a minute. Rejected (the canvas is unchanged) when the image cannot be generated, for example when the request is refused.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the image shows, as a descriptive sentence (subject, setting, mood). Not a list of keywords.' },
        aspectRatio: { type: 'string', enum: IMAGE_ASPECT_RATIOS, description: `The image shape (width:height). Default ${DEFAULT_IMAGE_ASPECT_RATIO}.` },
        style: { type: 'string', enum: IMAGE_STYLES, description: `The look of the image. Default ${DEFAULT_IMAGE_STYLE}.` },
        transparent: { type: 'boolean', description: 'A transparent background (for icons or cut-out objects). Default false.' },
        ...positionProperties,
      },
      required: ['prompt'],
    },
  },
  run: (ctx, args) => {
    if (!args.prompt.trim()) throw new CanvasToolError('"prompt" must describe the image');
    const prepared = ctx.preparedImages.shift();
    if (!prepared) throw new CanvasToolError('images cannot be generated here');
    if (!prepared.ok) throw new CanvasToolError(prepared.error);
    const assets = new Map(ctx.assets);
    assets.set(prepared.assetId, { ...prepared.info, generation: generationRequestFromArgs(args) });
    return createImageTool.run({ ...ctx, assets }, { assetId: prepared.assetId, x: args.x, y: args.y });
  },
};

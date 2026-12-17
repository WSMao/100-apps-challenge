/**
 * The async step before a chat batch with `generate_image` calls (spec #252, #287). UI-free.
 * Path: src/aiImages/prepareGeneratedImages.ts
 *
 * Canvas tool batches are synchronous, so the images are generated and stored as Assets first; the batch
 * then only places them (`ExecuteOptions.preparedImages`). Nothing here touches the canvas, so a stop or a
 * failure leaves it as it was. The caller calls `discard()` when the batch did not put them on the Page
 * (it failed, was stopped or the project changed), so no Asset is left behind.
 */
import { type CreativeNeuroDB } from '../db/index.ts';
import type { ImageService } from '../ai/image/types.ts';
import { generationRequestFromArgs, generateImageTool, type GenerateImageArgs } from '../canvasTools/tools/generateImage.ts';
import { validateArgs } from '../canvasTools/schema.ts';
import type { CanvasToolCall } from '../canvasTools/types.ts';
import { MAX_IMAGES_PER_BATCH, prepareImageBatch, type PreparedImageBatch } from './prepareImageBatch.ts';

/** How many images one batch may generate. */
export const MAX_GENERATED_IMAGES_PER_BATCH = MAX_IMAGES_PER_BATCH;

export type PreparedGeneratedImages = PreparedImageBatch;

export interface PrepareGeneratedImagesArgs {
  calls: readonly CanvasToolCall[];
  /** Missing: the calls get an error ("not available"). */
  service: ImageService | undefined;
  projectId: string;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** Generates and stores the images the `generate_image` calls of a batch need. Never throws. */
export function prepareGeneratedImages({ calls, service, projectId, signal, database }: PrepareGeneratedImagesArgs): Promise<PreparedGeneratedImages> {
  return prepareImageBatch<GenerateImageArgs>({
    calls,
    toolName: 'generate_image',
    verb: 'generated',
    projectId,
    signal,
    database,
    // A call the batch rejects before running it needs nothing, and the batch stops there.
    parse: (call) => {
      if (validateArgs(generateImageTool.definition.parameters, call.args ?? {})) return null;
      const args = (call.args ?? {}) as unknown as GenerateImageArgs;
      return args.prompt.trim() ? args : null;
    },
    run: async (args, save) => {
      if (!service) return { stop: true, error: 'image generation is not available' };
      const request = generationRequestFromArgs(args);
      const image = await service.generate(request, { signal });
      if (signal?.aborted) throw new DOMException('stopped', 'AbortError');
      return { saved: await save(image, request.prompt) };
    },
  });
}

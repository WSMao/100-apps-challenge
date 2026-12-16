/**
 * The async step before a chat batch with `generate_image` calls (spec #252, #287). UI-free.
 * Path: src/aiImages/prepareGeneratedImages.ts
 *
 * Canvas tool batches are synchronous, so the images are generated and stored as Assets first; the batch
 * then only places them (`ExecuteOptions.preparedImages`). Nothing here touches the canvas, so a stop or a
 * failure leaves it as it was. The caller calls `discard()` when the batch did not put them on the Page
 * (it failed, was stopped or the project changed), so no Asset is left behind.
 * #290 (chat image editing) can add its own preparer beside this one the same way.
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import { AiProxyError } from '../ai/aiProxyClient.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import { ImageRefusedError, type ImageService } from '../ai/image/types.ts';
import { generationRequestFromArgs, generateImageTool, type GenerateImageArgs } from '../canvasTools/tools/generateImage.ts';
import { validateArgs } from '../canvasTools/schema.ts';
import type { CanvasToolCall, PreparedImage } from '../canvasTools/types.ts';
import { generatedImageFileName, saveGeneratedImage } from './generatedImage.ts';

/** How many images one batch may generate (each takes up to a minute and a Gemini call). */
export const MAX_GENERATED_IMAGES_PER_BATCH = 4;

export interface PreparedGeneratedImages {
  /** One per `generate_image` call, in call order (shorter than the calls when it stopped at a failure). */
  images: PreparedImage[];
  /** True when the signal aborted before everything was made (the Assets are already deleted). */
  cancelled: boolean;
  /** Deletes the stored Assets (call when the batch did not place them). */
  discard(): Promise<void>;
}

export interface PrepareGeneratedImagesArgs {
  calls: readonly CanvasToolCall[];
  /** Missing: the calls get an error ("not available"). */
  service: ImageService | undefined;
  projectId: string;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** What the AI is told when an image could not be made (it relays this to the user). */
export function describeImageFailure(error: unknown): string {
  if (error instanceof ImageRefusedError) return 'image generation was refused or returned no image (the description may break the safety rules); suggest another description';
  if (error instanceof AiProxyError) return `image generation failed (${error.code}); the user may need to check the AI setup or try again later`;
  return 'image generation failed; try again later';
}

/** Generates and stores the images the `generate_image` calls of a batch need. Never throws. */
export async function prepareGeneratedImages({
  calls,
  service,
  projectId,
  signal,
  database = db,
}: PrepareGeneratedImagesArgs): Promise<PreparedGeneratedImages> {
  const images: PreparedImage[] = [];
  const stored: string[] = [];
  let cancelled = false;
  const discard = async () => {
    await Promise.all(stored.splice(0).map((id) => deleteAsset(id, database).catch(() => undefined)));
  };

  for (const call of calls) {
    if (call.name !== 'generate_image') continue;
    // A call the batch rejects before running it needs nothing, and the batch stops there.
    if (validateArgs(generateImageTool.definition.parameters, call.args ?? {})) break;
    const args = (call.args ?? {}) as unknown as GenerateImageArgs;
    if (!args.prompt.trim()) break;
    if (images.length >= MAX_GENERATED_IMAGES_PER_BATCH) {
      images.push({ ok: false, error: `at most ${MAX_GENERATED_IMAGES_PER_BATCH} images can be generated in one reply; ask again for the rest` });
      break;
    }
    if (!service) {
      images.push({ ok: false, error: 'image generation is not available' });
      break;
    }
    const request = generationRequestFromArgs(args);
    try {
      const image = await service.generate(request, { signal });
      if (signal?.aborted) throw new DOMException('stopped', 'AbortError');
      const saved = await saveGeneratedImage(image, projectId, {
        fileName: generatedImageFileName(request.prompt, image.mimeType),
        database,
      });
      stored.push(saved.assetId);
      if (signal?.aborted) throw new DOMException('stopped', 'AbortError');
      images.push({ ok: true, assetId: saved.assetId, info: { fileName: saved.fileName, width: saved.width, height: saved.height } });
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        cancelled = true;
        await discard();
        break;
      }
      images.push({ ok: false, error: describeImageFailure(error) });
      break;
    }
  }
  return { images, cancelled, discard };
}

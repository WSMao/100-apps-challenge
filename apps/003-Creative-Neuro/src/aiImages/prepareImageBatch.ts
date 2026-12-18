/**
 * The shared skeleton of the async step before a chat batch with image calls (spec #252, #287, #290). UI-free.
 * Path: src/aiImages/prepareImageBatch.ts
 *
 * Canvas tool batches are synchronous, so the service calls and the Asset saving happen first; the batch then
 * only uses the results (`ExecuteOptions.preparedImages` / `preparedEdits`). Nothing here touches the canvas, so
 * a stop or a failure leaves it as it was. The caller calls `discard()` when the batch did not keep the results.
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import type { GeneratedImage } from '../ai/image/types.ts';
import type { CanvasToolCall, PreparedImage } from '../canvasTools/types.ts';
import { describeImageFailure } from './imageOutcome.ts';
import { generatedImageFileName, saveGeneratedImage, type SavedImageAsset } from './generatedImage.ts';

/** How many images one batch may make (each takes up to a minute and a Gemini call). */
export const MAX_IMAGES_PER_BATCH = 4;

export interface PreparedImageBatch {
  /** One per call, in call order (shorter than the calls when it stopped at a failure). */
  images: PreparedImage[];
  /** True when the signal aborted before everything was made (the Assets are already deleted). */
  cancelled: boolean;
  /** Deletes the stored Assets (call when the batch did not keep them). */
  discard(): Promise<void>;
}

/** What one call's step answers: stop the batch (with this error for the AI, if any), or the saved Asset. */
export type ImageStep = { stop: true; error?: string } | { saved: SavedImageAsset };

export interface PrepareImageBatchArgs<Args> {
  calls: readonly CanvasToolCall[];
  /** Which calls belong to this preparer. */
  toolName: string;
  /** "generated" or "edited", for the limit message. */
  verb: string;
  /** The call's arguments, or null when the batch itself rejects the call (it stops there and reports why). */
  parse(call: CanvasToolCall): Args | null;
  /**
   * Makes the image for one call. Calls `save` with the service's image and the base of the file name; may
   * throw (an abort stops the batch, anything else becomes an error for the AI via `describeFailure`).
   */
  run(args: Args, save: (image: GeneratedImage, fileNameBase: string) => Promise<SavedImageAsset>): Promise<ImageStep>;
  /** Default: `describeImageFailure`. */
  describeFailure?(error: unknown): string;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
  projectId: string;
}

const stopped = () => new DOMException('stopped', 'AbortError');

export async function prepareImageBatch<Args>({
  calls,
  toolName,
  verb,
  parse,
  run,
  describeFailure = describeImageFailure,
  signal,
  database = db,
  projectId,
}: PrepareImageBatchArgs<Args>): Promise<PreparedImageBatch> {
  const images: PreparedImage[] = [];
  const stored: { assetId: string; projectId: string }[] = [];
  let cancelled = false;
  const discard = async () => {
    await Promise.all(stored.splice(0).map((s) => deleteAsset(s.assetId, s.projectId, database).catch(() => undefined)));
  };
  const save = async (image: GeneratedImage, fileNameBase: string): Promise<SavedImageAsset> => {
    const saved = await saveGeneratedImage(image, projectId, { fileName: generatedImageFileName(fileNameBase, image.mimeType), database });
    stored.push({ assetId: saved.assetId, projectId: saved.projectId });
    if (signal?.aborted) throw stopped();
    return saved;
  };

  for (const call of calls) {
    if (call.name !== toolName) continue;
    const args = parse(call);
    if (!args) break;
    if (images.length >= MAX_IMAGES_PER_BATCH) {
      images.push({ ok: false, error: `at most ${MAX_IMAGES_PER_BATCH} images can be ${verb} in one reply; ask again for the rest` });
      break;
    }
    try {
      const step = await run(args, save);
      if ('stop' in step) {
        if (step.error) images.push({ ok: false, error: step.error });
        break;
      }
      const { saved } = step;
      images.push({ ok: true, assetId: saved.assetId, info: { fileName: saved.fileName, width: saved.width, height: saved.height } });
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) {
        cancelled = true;
        await discard();
        break;
      }
      images.push({ ok: false, error: describeFailure(error) });
      break;
    }
  }
  return { images, cancelled, discard };
}

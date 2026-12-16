/**
 * The async step before a chat batch with `edit_image` calls (spec #252, #290). UI-free.
 * Path: src/aiImages/prepareEditedImages.ts
 *
 * Like `prepareGeneratedImages` (#287): the service call and the Asset saving happen before the synchronous
 * batch, which then only attaches each result to its Image as the pending new image (`edit_image`). Nothing
 * here touches the canvas, so a stop or a failure leaves it as it was. The Image shows "generating" while its
 * edit runs (the job registry, as for editing by hand). The caller calls `discard()` when the batch did not
 * keep the results.
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import type { ImageService } from '../ai/image/types.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { editImageTool, requireEditableImage, type EditImageArgs } from '../canvasTools/tools/editImage.ts';
import { validateArgs } from '../canvasTools/schema.ts';
import type { CanvasToolCall, PreparedImage } from '../canvasTools/types.ts';
import { generatedImageFileName, saveGeneratedImage } from './generatedImage.ts';
import { loadImagePayload } from './editImage.ts';
import { describeImageFailure } from './prepareGeneratedImages.ts';
import { PAGE_SCOPE, imageScopeKey } from './pendingImage.ts';
import { startImageJob } from './imageJobs.ts';

/** How many images one batch may edit (each takes up to a minute and a Gemini call). */
export const MAX_EDITED_IMAGES_PER_BATCH = 4;

export interface PreparedEditedImages {
  /** One per `edit_image` call, in call order (shorter than the calls when it stopped at a failure). */
  images: PreparedImage[];
  /** True when the signal aborted before everything was made (the Assets are already deleted). */
  cancelled: boolean;
  /** Deletes the stored Assets (call when the batch did not attach them). */
  discard(): Promise<void>;
}

export interface PrepareEditedImagesArgs {
  calls: readonly CanvasToolCall[];
  store: CanvasToolStore;
  /** Missing: the calls get an error ("not available"). */
  service: ImageService | undefined;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** Edits the pictures the `edit_image` calls of a batch need and stores the results as Assets. Never throws. */
export async function prepareEditedImages({ calls, store, service, signal, database = db }: PrepareEditedImagesArgs): Promise<PreparedEditedImages> {
  const images: PreparedImage[] = [];
  const stored: string[] = [];
  const seen = new Set<string>();
  let cancelled = false;
  const discard = async () => {
    await Promise.all(stored.splice(0).map((id) => deleteAsset(id, database).catch(() => undefined)));
  };

  for (const call of calls) {
    if (call.name !== 'edit_image') continue;
    // A call the batch rejects before running it needs nothing, and the batch stops there.
    if (validateArgs(editImageTool.definition.parameters, call.args ?? {})) break;
    const args = (call.args ?? {}) as unknown as EditImageArgs;
    if (!args.instruction.trim()) break;
    const fail = (error: string) => {
      images.push({ ok: false, error });
    };
    if (images.length >= MAX_EDITED_IMAGES_PER_BATCH) {
      fail(`at most ${MAX_EDITED_IMAGES_PER_BATCH} images can be edited in one reply; ask again for the rest`);
      break;
    }
    if (!service) {
      fail('image editing is not available');
      break;
    }
    if (seen.has(args.id)) {
      fail(`"${args.id}" is already edited by an earlier call of this reply; one edit per Image`);
      break;
    }
    seen.add(args.id);
    try {
      requireEditableImage(store.getState(), args.id);
    } catch (error) {
      // Rejected by the tool itself (unknown, locked, not an Image, new image waiting): it reports why.
      break;
    }
    const job = startImageJob(imageScopeKey(PAGE_SCOPE, args.id));
    if (!job) {
      fail(`"${args.id}" is already being edited or generated; wait for it to finish`);
      break;
    }
    const projectId = store.getState().project.id;
    try {
      const picture = await loadImagePayload(store.getState().nodes[args.id].data.assetId as string, database);
      if (!picture) throw new Error('the picture is not available');
      const edited = await service.edit({ image: picture, instruction: args.instruction.trim() }, { signal: signal ?? job.signal });
      if (signal?.aborted || job.signal.aborted) throw new DOMException('stopped', 'AbortError');
      const saved = await saveGeneratedImage(edited, projectId, {
        fileName: generatedImageFileName(args.instruction, edited.mimeType),
        database,
      });
      stored.push(saved.assetId);
      if (signal?.aborted || job.signal.aborted) throw new DOMException('stopped', 'AbortError');
      images.push({ ok: true, assetId: saved.assetId, info: { fileName: saved.fileName, width: saved.width, height: saved.height } });
      job.finish();
    } catch (error) {
      if (signal?.aborted || job.signal.aborted || isAbortError(error)) {
        job.finish();
        cancelled = true;
        await discard();
        break;
      }
      job.finish();
      fail(describeImageFailure(error).replace('generation', 'editing'));
      break;
    }
  }
  return { images, cancelled, discard };
}

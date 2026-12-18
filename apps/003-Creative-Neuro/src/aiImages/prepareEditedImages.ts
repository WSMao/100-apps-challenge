/**
 * The async step before a chat batch with `edit_image` calls (spec #252, #290). UI-free.
 * Path: src/aiImages/prepareEditedImages.ts
 *
 * Like `prepareGeneratedImages` (#287), on `prepareImageBatch`: the service call and the Asset saving happen before the synchronous
 * batch, which then only attaches each result to its Image as the pending new image (`edit_image`). Nothing
 * here touches the canvas, so a stop or a failure leaves it as it was. The Image shows "generating" while its
 * edit runs (the job registry, as for editing by hand). The caller calls `discard()` when the batch did not
 * keep the results.
 */
import { db, type CreativeNeuroDB } from '../db/index.ts';
import type { ImageService } from '../ai/image/types.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { editImageTool, requireEditableImage, type EditImageArgs } from '../canvasTools/tools/editImage.ts';
import { validateArgs } from '../canvasTools/schema.ts';
import type { CanvasToolCall } from '../canvasTools/types.ts';
import { loadImagePayload } from './editImage.ts';
import { describeImageFailure } from './imageOutcome.ts';
import { PAGE_SCOPE, imageScopeKey } from './pendingImage.ts';
import { startImageJob } from './imageJobs.ts';
import { MAX_IMAGES_PER_BATCH, prepareImageBatch, type PreparedImageBatch } from './prepareImageBatch.ts';

/** How many images one batch may edit. */
export const MAX_EDITED_IMAGES_PER_BATCH = MAX_IMAGES_PER_BATCH;

export type PreparedEditedImages = PreparedImageBatch;

export interface PrepareEditedImagesArgs {
  calls: readonly CanvasToolCall[];
  store: CanvasToolStore;
  /** Missing: the calls get an error ("not available"). */
  service: ImageService | undefined;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** Edits the pictures the `edit_image` calls of a batch need and stores the results as Assets. Never throws. */
export function prepareEditedImages({ calls, store, service, signal, database = db }: PrepareEditedImagesArgs): Promise<PreparedEditedImages> {
  const seen = new Set<string>();
  return prepareImageBatch<EditImageArgs>({
    calls,
    toolName: 'edit_image',
    verb: 'edited',
    projectId: store.getState().project.id,
    signal,
    database,
    describeFailure: (error) => describeImageFailure(error).replace('generation', 'editing'),
    parse: (call) => {
      // A call the batch rejects before running it needs nothing, and the batch stops there.
      if (validateArgs(editImageTool.definition.parameters, call.args ?? {})) return null;
      const args = (call.args ?? {}) as unknown as EditImageArgs;
      return args.instruction.trim() ? args : null;
    },
    run: async (args, save) => {
      if (!service) return { stop: true, error: 'image editing is not available' };
      if (seen.has(args.id)) return { stop: true, error: `"${args.id}" is already edited by an earlier call of this reply; one edit per Image` };
      seen.add(args.id);
      try {
        requireEditableImage(store.getState(), args.id);
      } catch {
        // Rejected by the tool itself (unknown, locked, not an Image, new image waiting): it reports why.
        return { stop: true };
      }
      const job = startImageJob(imageScopeKey(PAGE_SCOPE, args.id));
      if (!job) return { stop: true, error: `"${args.id}" is already being edited or generated; wait for it to finish` };
      const checkStopped = () => {
        if (signal?.aborted || job.signal.aborted) throw new DOMException('stopped', 'AbortError');
      };
      try {
        const node = store.getState().nodes[args.id];
        const picture = await loadImagePayload(node.data.assetId as string, store.getState().project.id, database);
        if (!picture) throw new Error('the picture is not available');
        const edited = await service.edit(
          { image: picture, instruction: args.instruction.trim(), ...(node.data.aiImage?.transparent ? { transparent: true } : {}) },
          { signal: signal ?? job.signal }
        );
        checkStopped();
        const saved = await save(edited, args.instruction);
        checkStopped();
        return { saved };
      } finally {
        job.finish();
      }
    },
  });
}

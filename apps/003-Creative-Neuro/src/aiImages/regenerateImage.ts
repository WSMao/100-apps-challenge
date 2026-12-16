/**
 * Regenerating an AI-generated Image (spec #252, #288). UI-free.
 * Path: src/aiImages/regenerateImage.ts
 *
 * - `storePendingImage(...)`: the shared tail of every "new image for an existing Image" flow (regenerate here,
 *   edit with AI #289, the chat's edit tool #290): saves the service's image as an Asset and attaches it to the
 *   Image as its pending image, as one Undo step, with cancel / Lock / deleted-meanwhile checks.
 * - `regenerateImage(...)`: asks the service again with the description and settings the Image remembers
 *   (`data.aiImage`), then `storePendingImage`.
 * No new object is created; the original picture stays until the user chooses the new one.
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import type { GeneratedImage, ImageService } from '../ai/image/types.ts';
import { generatedImageFileName, saveGeneratedImage } from './generatedImage.ts';
import { canRegenerateImage, getImageNode, imageLockReason, setPendingImage, type ImageScope } from './pendingImage.ts';

export type PendingImageOutcome =
  | { status: 'pending'; assetId: string }
  | { status: 'cancelled' }
  /** The Image is locked, gone or cannot be regenerated: nothing was changed. */
  | { status: 'blocked'; message: string }
  /** `error`: an `AiProxyError`, an `ImageRefusedError`, or anything else that went wrong. */
  | { status: 'failed'; error: unknown };

export interface StorePendingImageArgs {
  store: CanvasToolStore;
  scope: ImageScope;
  nodeId: string;
  /** Produces the new image (a service call). Aborting it should reject with an `AbortError`. */
  produce: () => Promise<GeneratedImage>;
  /** Base of the new Asset's file name (a description or instruction). */
  fileNameBase: string;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** Runs `produce`, saves its image as an Asset and attaches it to the Image as its pending image. Never throws. */
export async function storePendingImage({
  store,
  scope,
  nodeId,
  produce,
  fileNameBase,
  signal,
  database = db,
}: StorePendingImageArgs): Promise<PendingImageOutcome> {
  let savedId: string | undefined;
  try {
    const image = await produce();
    if (signal?.aborted) return { status: 'cancelled' };
    const projectId = store.getState().project.id;
    const saved = await saveGeneratedImage(image, projectId, {
      fileName: generatedImageFileName(fileNameBase, image.mimeType),
      database,
    });
    savedId = saved.assetId;
    if (signal?.aborted || store.getState().project.id !== projectId) {
      await deleteAsset(saved.assetId, database);
      return { status: 'cancelled' };
    }
    // Nothing can change between this check and the write: both are synchronous.
    const result = setPendingImage(store, scope, nodeId, {
      assetId: saved.assetId,
      fileName: saved.fileName,
      naturalWidth: saved.width,
      naturalHeight: saved.height,
    });
    if (!result.ok) {
      await deleteAsset(saved.assetId, database);
      return { status: 'blocked', message: result.message };
    }
    return { status: 'pending', assetId: saved.assetId };
  } catch (error) {
    if (savedId) await deleteAsset(savedId, database).catch(() => undefined);
    if (signal?.aborted || isAbortError(error)) return { status: 'cancelled' };
    return { status: 'failed', error };
  }
}

export interface RegenerateImageArgs {
  service: ImageService;
  store: CanvasToolStore;
  scope: ImageScope;
  nodeId: string;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** Generates the Image again from its remembered description and settings; the result becomes its pending image. */
export async function regenerateImage({ service, store, scope, nodeId, signal, database }: RegenerateImageArgs): Promise<PendingImageOutcome> {
  const state = store.getState();
  const node = getImageNode(state, scope, nodeId);
  if (!node || !canRegenerateImage(node)) {
    return { status: 'blocked', message: `"${nodeId}" has no description to generate it again from` };
  }
  const locked = imageLockReason(state, scope, nodeId);
  if (locked) return { status: 'blocked', message: `${locked} (cannot change it)` };
  const request = { ...node.data.aiImage! };
  return storePendingImage({
    store,
    scope,
    nodeId,
    produce: () => service.generate(request, { signal }),
    fileNameBase: request.prompt,
    signal,
    database,
  });
}

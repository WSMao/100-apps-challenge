/**
 * Putting a generated image into an Image inside a Diagram or MindMap (spec #252, #291). UI-free.
 * Path: src/aiImages/innerImage.ts
 *
 * An empty Image keeps its place, width and caption and takes the generated picture (its height follows the
 * picture's shape; the request is remembered as `data.aiImage` so it can be regenerated later). An Image that
 * already shows a picture is never overwritten: the result becomes its pending new image (#288 flow).
 * One store write, so one Undo step; a locked Image is refused (ADR-0001).
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import type { ImageGenerationRequest, ImageService } from '../ai/image/types.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { generatedImageFileName, saveGeneratedImage, type SavedImageAsset } from './generatedImage.ts';
import { canEditImage } from './editImage.ts';
import type { ImageOutcome } from './imageOutcome.ts';
import { storePendingImage } from './regenerateImage.ts';
import { checkImage, writeImage, type ImageScope, type PendingImageResult } from './pendingImage.ts';

/** The saved image becomes the Image's picture. Synchronous: call it right after the last await. */
export function putGeneratedImageInNode(
  store: CanvasToolStore,
  scope: ImageScope,
  nodeId: string,
  saved: SavedImageAsset,
  generation: ImageGenerationRequest
): PendingImageResult {
  const checked = checkImage(store, scope, nodeId);
  if ('error' in checked) return checked.error;
  const width = checked.node.width ?? 240;
  const ratio = saved.width > 0 && saved.height > 0 ? saved.height / saved.width : null;
  const height = ratio ? Math.max(1, Math.round(width * ratio)) : (checked.node.height ?? 180);
  writeImage(store, scope, nodeId, {
    width,
    height,
    data: {
      assetId: saved.assetId,
      src: undefined,
      fileName: saved.fileName,
      naturalWidth: saved.width,
      naturalHeight: saved.height,
      aiImage: { ...generation },
      pendingImage: undefined,
    },
  });
  return { ok: true };
}

export type GenerateIntoNodeOutcome = ImageOutcome | { status: 'added'; assetId: string } | { status: 'pending'; assetId: string };

/**
 * Generates an image for the Image `nodeId` of `scope`. Never throws; a failed or cancelled run changes nothing.
 * An empty Image takes the picture directly (`added`). One that already shows a picture gets the result as a
 * pending new image (`pending`), as regenerate does, so the user compares and chooses; a pending image already
 * there is replaced only after the caller asked the user (`askReplacePendingImage`).
 */
export async function generateImageIntoNode({
  service,
  store,
  scope,
  nodeId,
  request,
  signal,
  database = db,
}: {
  service: ImageService;
  store: CanvasToolStore;
  scope: ImageScope;
  nodeId: string;
  request: ImageGenerationRequest;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}): Promise<GenerateIntoNodeOutcome> {
  const before = checkImage(store, scope, nodeId);
  if ('error' in before) return { status: 'blocked', message: before.error.ok ? '' : before.error.message };
  if (canEditImage(before.node)) {
    return storePendingImage({ store, scope, nodeId, produce: () => service.generate(request, { signal }), fileNameBase: request.prompt, signal, database });
  }
  let saved: SavedImageAsset | undefined;
  try {
    const image = await service.generate(request, { signal });
    if (signal?.aborted) return { status: 'cancelled' };
    const projectId = store.getState().project.id;
    saved = await saveGeneratedImage(image, projectId, { fileName: generatedImageFileName(request.prompt, image.mimeType), database });
    if (signal?.aborted || store.getState().project.id !== projectId) {
      await deleteAsset(saved.assetId, saved.projectId, database);
      return { status: 'cancelled' };
    }
    const put = putGeneratedImageInNode(store, scope, nodeId, saved, request);
    if (!put.ok) {
      await deleteAsset(saved.assetId, saved.projectId, database);
      return { status: 'blocked', message: put.message };
    }
    return { status: 'added', assetId: saved.assetId };
  } catch (error) {
    if (saved) await deleteAsset(saved.assetId, saved.projectId, database).catch(() => undefined);
    if (signal?.aborted || isAbortError(error)) return { status: 'cancelled' };
    return { status: 'failed', error };
  }
}

/**
 * Putting a generated image into an Image inside a Diagram or MindMap (spec #252, #291). UI-free.
 * Path: src/aiImages/innerImage.ts
 *
 * The Image keeps its place, width and caption; the generated picture replaces what it showed (an empty
 * placeholder or an earlier picture, any pending new image is dropped with it), its height follows the
 * new picture's shape, and the request is remembered as `data.aiImage` so it can be regenerated later.
 * One store write, so one Undo step; a locked Image is refused (ADR-0001).
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import type { ImageGenerationRequest, ImageService } from '../ai/image/types.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { generatedImageFileName, saveGeneratedImage, type SavedImageAsset } from './generatedImage.ts';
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

export type GenerateIntoNodeOutcome =
  | { status: 'added'; assetId: string }
  | { status: 'cancelled' }
  | { status: 'blocked'; message: string }
  | { status: 'failed'; error: unknown };

/** Generates an image and puts it into the Image `nodeId` of `scope`. Never throws; a failed or cancelled run changes nothing. */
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
  let saved: SavedImageAsset | undefined;
  try {
    const image = await service.generate(request, { signal });
    if (signal?.aborted) return { status: 'cancelled' };
    const projectId = store.getState().project.id;
    saved = await saveGeneratedImage(image, projectId, { fileName: generatedImageFileName(request.prompt, image.mimeType), database });
    if (signal?.aborted || store.getState().project.id !== projectId) {
      await deleteAsset(saved.assetId, database);
      return { status: 'cancelled' };
    }
    const put = putGeneratedImageInNode(store, scope, nodeId, saved, request);
    if (!put.ok) {
      await deleteAsset(saved.assetId, database);
      return { status: 'blocked', message: put.message };
    }
    return { status: 'added', assetId: saved.assetId };
  } catch (error) {
    if (saved) await deleteAsset(saved.assetId, database).catch(() => undefined);
    if (signal?.aborted || isAbortError(error)) return { status: 'cancelled' };
    return { status: 'failed', error };
  }
}

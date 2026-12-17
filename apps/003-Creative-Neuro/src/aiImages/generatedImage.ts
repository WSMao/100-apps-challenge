/**
 * Putting an AI-generated image on the Page (spec #252, #292). UI-free; the generate dialog, the
 * right-click entry (#286) and the chat's generate tool (#287) all go through here.
 * Path: src/aiImages/generatedImage.ts
 *
 * - `saveGeneratedImage(image, projectId)`: stores the service's image as an Asset (IndexedDB, ADR-0003).
 * - `addGeneratedImage(store, saved, generation, placement)`: puts it on the current Page with the canvas
 *   tool `create_image`, as one Undo step, recording `generation` on the Image as `data.aiImage`.
 * - `generateImageOntoPage({ service, store, request, placement, signal })`: both, around the service call,
 *   with cancel and errors handled so that a failed or cancelled run leaves the canvas and Assets as they were.
 */
import { db, deleteAsset, type CreativeNeuroDB } from '../db/index.ts';
import { importImageFile } from '../utils/imageImport.ts';
import { executeCanvasToolCalls, type CanvasToolStore, type VisibleArea } from '../canvasTools/index.ts';
import { isAbortError } from '../ai/isAbortError.ts';
import type { GeneratedImage, ImageGenerationRequest, ImageService } from '../ai/image/types.ts';
import { imageSizeFromBase64 } from '../ai/image/imageSize.ts';

/** A generated image stored as an Asset of the project. */
export interface SavedImageAsset {
  assetId: string;
  projectId: string;
  fileName: string;
  /** Natural size in px. */
  width: number;
  height: number;
}

/**
 * Where a generated Image goes on the current Page:
 * - `{ visibleArea }`: a free spot the user can see (beside it when it is full), as the chat places objects.
 * - `{ position }`: its top-left corner at that Page point (the right-click entry, #286).
 * - `{}`: no view known (no canvas mounted): the canvas tools' fixed spot.
 */
export type GeneratedImagePlacement = { visibleArea?: VisibleArea; position?: undefined } | { position: { x: number; y: number }; visibleArea?: undefined };

/** How long a file name made from a description may be (before the extension). */
const FILE_NAME_LENGTH = 40;

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

/** A file name for a generated image: its description, shortened, plus the extension of its type. */
export function generatedImageFileName(prompt: string, mimeType: string): string {
  const base = prompt.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, FILE_NAME_LENGTH).trim() || 'AI image';
  return `${base}.${EXTENSIONS[mimeType] ?? 'png'}`;
}

/** Stores `image` as an Asset of `projectId` (the same path as an imported image file). */
export async function saveGeneratedImage(
  image: GeneratedImage,
  projectId: string,
  { fileName = 'AI image.png', database = db }: { fileName?: string; database?: CreativeNeuroDB } = {}
): Promise<SavedImageAsset> {
  const binary = atob(image.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const knownSize =
    image.width && image.height ? { width: image.width, height: image.height } : imageSizeFromBase64(image.base64);
  const file = new File([bytes], fileName, { type: image.mimeType });
  const imported = await importImageFile(file, projectId, database, knownSize);
  return { assetId: imported.assetId, projectId, fileName, width: imported.naturalWidth, height: imported.naturalHeight };
}

export type AddGeneratedImageResult =
  | { ok: true; nodeId: string; placedBeside?: string[] }
  | { ok: false; error: string };

/**
 * Puts a saved generated image on the current Page as one Undo step (canvas tool `create_image`), sized as
 * an imported image of its shape, recording `generation` as `data.aiImage`. Synchronous: call it right
 * after the last await, so nothing can change in between.
 */
export function addGeneratedImage(
  store: CanvasToolStore,
  saved: SavedImageAsset,
  generation: ImageGenerationRequest,
  placement: GeneratedImagePlacement = {}
): AddGeneratedImageResult {
  const assets = new Map([[saved.assetId, { fileName: saved.fileName, width: saved.width, height: saved.height, generation }]]);
  const args = { assetId: saved.assetId, ...(placement.position ? { x: placement.position.x, y: placement.position.y } : {}) };
  const batch = executeCanvasToolCalls(store, [{ name: 'create_image', args }], {
    assets,
    visibleArea: placement.position ? undefined : placement.visibleArea,
  });
  const [call] = batch.results;
  if (!batch.ok || call?.status !== 'ok') {
    return { ok: false, error: call?.status === 'error' ? call.error : 'the Image could not be added' };
  }
  return { ok: true, nodeId: call.result.id as string, ...(batch.placedBeside ? { placedBeside: batch.placedBeside } : {}) };
}

export type GenerateImageOutcome =
  | { status: 'added'; nodeId: string; assetId: string; placedBeside?: string[] }
  | { status: 'cancelled' }
  /** `error`: an `AiProxyError`, an `ImageRefusedError`, or anything else that went wrong. */
  | { status: 'failed'; error: unknown };

export interface GenerateImageOntoPageArgs {
  service: ImageService;
  store: CanvasToolStore;
  request: ImageGenerationRequest;
  placement?: GeneratedImagePlacement;
  /** Cancels the generation; once aborted nothing is added and no Asset is kept. */
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** Generates an image and puts it on the current Page. Never throws. */
export async function generateImageOntoPage({
  service,
  store,
  request,
  placement = {},
  signal,
  database = db,
}: GenerateImageOntoPageArgs): Promise<GenerateImageOutcome> {
  let saved: SavedImageAsset | undefined;
  try {
    const image = await service.generate(request, { signal });
    if (signal?.aborted) return { status: 'cancelled' };
    const projectId = store.getState().project.id;
    saved = await saveGeneratedImage(image, projectId, {
      fileName: generatedImageFileName(request.prompt, image.mimeType),
      database,
    });
    if (signal?.aborted || store.getState().project.id !== projectId) {
      await deleteAsset(saved.assetId, saved.projectId, database);
      return { status: 'cancelled' };
    }
    const added = addGeneratedImage(store, saved, request, placement);
    if (!added.ok) {
      await deleteAsset(saved.assetId, saved.projectId, database);
      return { status: 'failed', error: new Error(added.error) };
    }
    return {
      status: 'added',
      nodeId: added.nodeId,
      assetId: saved.assetId,
      ...(added.placedBeside ? { placedBeside: added.placedBeside } : {}),
    };
  } catch (error) {
    if (saved) await deleteAsset(saved.assetId, saved.projectId, database).catch(() => undefined);
    if (signal?.aborted || isAbortError(error)) return { status: 'cancelled' };
    return { status: 'failed', error };
  }
}

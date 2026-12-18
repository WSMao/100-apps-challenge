/**
 * Editing an Image with AI (spec #252, #289). UI-free.
 * Path: src/aiImages/editImage.ts
 *
 * `editImage(...)` sends the Image's current picture and an instruction to the image service (`edit`); the result
 * becomes the Image's pending new image (`storePendingImage`). It works for AI-generated and imported Images
 * alike: it needs only the stored picture, not a remembered description. The chat's edit tool (#290) calls this.
 */
import { assetToDataUrl, db, getAsset, type CreativeNeuroDB } from '../db/index.ts';
import type { CanvasToolStore } from '../canvasTools/index.ts';
import type { ImageService } from '../ai/image/types.ts';
import type { NeuroNode } from '../types/index.ts';
import { blockedByLock } from './imageOutcome.ts';
import { getImageNode, imageLockReason, type ImageScope } from './pendingImage.ts';
import { storePendingImage, type PendingImageOutcome } from './regenerateImage.ts';

/** Whether "edit with AI" is offered: any Image that has a stored picture (imported or generated). */
export const canEditImage = (node: Pick<NeuroNode, 'type' | 'data'> | undefined): boolean =>
  node?.type === 'image' && typeof node.data?.assetId === 'string' && node.data.assetId.length > 0;

export interface EditImageArgs {
  service: ImageService;
  store: CanvasToolStore;
  scope: ImageScope;
  nodeId: string;
  /** What to change, e.g. "make the background white". */
  instruction: string;
  signal?: AbortSignal;
  database?: CreativeNeuroDB;
}

/** The Asset's bytes as the service wants them. */
export async function loadImagePayload(assetId: string, projectId: string, database: CreativeNeuroDB): Promise<{ mimeType: string; base64: string } | null> {
  const asset = await getAsset(assetId, projectId, database);
  if (!asset) return null;
  const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s.exec(await assetToDataUrl(asset));
  if (!match) return null;
  return { mimeType: asset.mimeType || match[1], base64: match[2] };
}

/** Edits the Image's picture as `instruction` says; the result becomes its pending new image. Never throws. */
export async function editImage({ service, store, scope, nodeId, instruction, signal, database = db }: EditImageArgs): Promise<PendingImageOutcome> {
  const state = store.getState();
  const node = getImageNode(state, scope, nodeId);
  const text = instruction.trim();
  if (!node || !canEditImage(node)) return { status: 'blocked', message: `"${nodeId}" has no picture to edit` };
  if (!text) return { status: 'blocked', message: 'Say what to change first' };
  const locked = imageLockReason(state, scope, nodeId);
  if (locked) return blockedByLock(locked);
  const assetId = node.data.assetId as string;
  return storePendingImage({
    store,
    scope,
    nodeId,
    produce: async () => {
      const image = await loadImagePayload(assetId, state.project.id, database);
      if (!image) throw new Error(`The picture of "${nodeId}" is not available`);
      return service.edit({ image, instruction: text, ...(node.data.aiImage?.transparent ? { transparent: true } : {}) }, { signal });
    },
    fileNameBase: text,
    signal,
    database,
  });
}

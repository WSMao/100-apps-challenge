/**
 * Canvas Tools - edit_image (change an Image on the Page with AI; #290)
 * Path: src/canvasTools/tools/editImage.ts
 *
 * Editing is async and batches are synchronous, so the caller makes the edited picture first
 * (`prepareEditedImages`, src/aiImages/) and passes it as `ExecuteOptions.preparedEdits`; this tool takes the
 * next one and attaches it to the Image as its pending new image (`setPendingImage`). It never replaces the
 * picture: the user chooses between the two, as after "edit with AI" by hand (#289, `action-image-edit`).
 */
import type { ProjectState } from '../../store/useProjectStore.ts';
import { PAGE_SCOPE, setPendingImage } from '../../aiImages/pendingImage.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { requireUnlockedPageObject } from '../pageObjects.ts';

export interface EditImageArgs {
  id: string;
  instruction: string;
}

/** The Image `id` on the Page when it can be edited now; otherwise rejects with what is in the way. */
export function requireEditableImage(state: ProjectState, id: string) {
  const node = requireUnlockedPageObject(state, id, 'change');
  if (node.type !== 'image') throw new CanvasToolError(`"${id}" is not an Image`);
  if (typeof node.data?.assetId !== 'string' || !node.data.assetId) throw new CanvasToolError(`"${id}" has no picture to edit`);
  if (node.data.pendingImage) {
    throw new CanvasToolError(`"${id}" already has a new image waiting for the user to choose or discard; ask them to decide on it first`);
  }
  return node;
}

export const editImageTool: CanvasTool<EditImageArgs> = {
  definition: {
    name: 'edit_image',
    description:
      'Edit the picture of an Image on the current Page with AI, following an instruction (for example "make the background white"). ' +
      'The result is a new image that waits next to the Image for the user to choose or discard: the Image itself is not changed. ' +
      'It can take up to a minute. Rejected when the Image or a Frame containing it is locked, when it already has a new image waiting, ' +
      'or when the image cannot be edited (for example it is refused).',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id of the Image to edit.' },
        instruction: { type: 'string', description: 'What to change in the picture, as a sentence.' },
      },
      required: ['id', 'instruction'],
    },
  },
  run: (ctx, args) => {
    if (!args.instruction.trim()) throw new CanvasToolError('"instruction" must say what to change');
    requireEditableImage(ctx.store.getState(), args.id);
    const prepared = ctx.preparedEdits.shift();
    if (!prepared) throw new CanvasToolError('images cannot be edited here');
    if (!prepared.ok) throw new CanvasToolError(prepared.error);
    const result = setPendingImage(ctx.store, PAGE_SCOPE, args.id, {
      assetId: prepared.assetId,
      fileName: prepared.info.fileName,
      naturalWidth: prepared.info.width ?? 0,
      naturalHeight: prepared.info.height ?? 0,
    });
    if (!result.ok) throw new CanvasToolError(result.message);
    return { id: args.id, pendingImage: true };
  },
};

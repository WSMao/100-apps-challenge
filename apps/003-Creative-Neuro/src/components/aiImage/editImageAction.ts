/**
 * "Edit with AI" on an Image, as the dialog runs it (spec #252, #289): the shared image job (`runImageJob`)
 * with the image service's `edit`; the result is the Image's pending new image.
 * Path: src/components/aiImage/editImageAction.ts
 */
import { getImageService } from '../../ai/aiServices.ts';
import { canEditImage, editImage, type ImageScope } from '../../aiImages/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { canRequestImageJob, runImageJob } from './runImageJob.ts';

/** Whether "Edit with AI" is offered: an Image with a picture (imported or generated), not locked, none running. */
export const canRequestEdit = (scope: ImageScope, nodeId: string): boolean => canRequestImageJob({ scope, nodeId }, canEditImage);

/** Starts the edit. Returns false when nothing was started (cancelled at the question, or not allowed). */
export async function requestEditImage(scope: ImageScope, nodeId: string, instruction: string): Promise<boolean> {
  if (!instruction.trim()) return false;
  return runImageJob({ scope, nodeId }, canEditImage, (signal) =>
    editImage({ service: getImageService(), store: useProjectStore, scope, nodeId, instruction, signal })
  );
}

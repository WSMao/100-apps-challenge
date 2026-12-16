/**
 * "Edit with AI" on an Image, as the dialog runs it (spec #252, #289): confirm when a new image is already
 * pending, start a job (progress, cancel on the Image's overlay), call the image service's `edit`, and leave
 * the result as the Image's pending new image. Errors stay on the overlay until dismissed. Never throws.
 * Path: src/components/aiImage/editImageAction.ts
 */
import { useProjectStore } from '../../store/projectStore.ts';
import { getImageService } from '../../ai/aiServices.ts';
import {
  canEditImage,
  editImage,
  getImageNode,
  imageLockReason,
  imageScopeKey,
  isImageJobRunning,
  startImageJob,
  type ImageScope,
} from '../../aiImages/index.ts';
import { askReplacePendingImage } from './pendingImageDialogState.ts';

/** Whether "Edit with AI" is offered: an Image with a picture (imported or generated), not locked, none running. */
export function canRequestEdit(scope: ImageScope, nodeId: string): boolean {
  const state = useProjectStore.getState();
  return (
    canEditImage(getImageNode(state, scope, nodeId)) &&
    !imageLockReason(state, scope, nodeId) &&
    !isImageJobRunning(imageScopeKey(scope, nodeId))
  );
}

/** Starts the edit. Returns false when nothing was started (cancelled at the question, or not allowed). */
export async function requestEditImage(scope: ImageScope, nodeId: string, instruction: string): Promise<boolean> {
  if (!canRequestEdit(scope, nodeId) || !instruction.trim()) return false;
  const node = getImageNode(useProjectStore.getState(), scope, nodeId);
  if (node?.data.pendingImage && !(await askReplacePendingImage())) return false;
  const job = startImageJob(imageScopeKey(scope, nodeId));
  if (!job) return false;
  void (async () => {
    try {
      const outcome = await editImage({ service: getImageService(), store: useProjectStore, scope, nodeId, instruction, signal: job.signal });
      if (outcome.status === 'failed') job.fail(outcome.error);
      else if (outcome.status === 'blocked') job.fail(new Error(outcome.message));
      else job.finish();
    } catch (error) {
      job.fail(error);
    }
  })();
  return true;
}

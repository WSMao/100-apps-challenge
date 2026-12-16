/**
 * "Regenerate" on an Image, as the buttons run it (spec #252, #288): confirm when a new image is already
 * pending, start a job (progress, cancel), call the image service, and leave the result as the Image's
 * pending new image. Errors stay on the Image's overlay until dismissed. Never throws.
 * Path: src/components/aiImage/regenerateImageAction.ts
 *
 * Edit with AI (#289) follows the same shape with `storePendingImage` and its own `produce`.
 */
import { useProjectStore } from '../../store/projectStore.ts';
import { getImageService } from '../../ai/aiServices.ts';
import {
  canRegenerateImage,
  getImageNode,
  imageLockReason,
  imageScopeKey,
  regenerateImage,
  startImageJob,
  isImageJobRunning,
  type ImageScope,
} from '../../aiImages/index.ts';
import { askReplacePendingImage } from './pendingImageDialogState.ts';

/** Whether the "Regenerate" button is offered for this Image: AI-generated, not locked, none running. */
export function canRequestRegenerate(scope: ImageScope, nodeId: string): boolean {
  const state = useProjectStore.getState();
  return (
    canRegenerateImage(getImageNode(state, scope, nodeId)) &&
    !imageLockReason(state, scope, nodeId) &&
    !isImageJobRunning(imageScopeKey(scope, nodeId))
  );
}

export async function requestRegenerateImage(scope: ImageScope, nodeId: string): Promise<void> {
  if (!canRequestRegenerate(scope, nodeId)) return;
  const node = getImageNode(useProjectStore.getState(), scope, nodeId);
  if (node?.data.pendingImage && !(await askReplacePendingImage())) return;
  const job = startImageJob(imageScopeKey(scope, nodeId));
  if (!job) return;
  try {
    const outcome = await regenerateImage({ service: getImageService(), store: useProjectStore, scope, nodeId, signal: job.signal });
    if (outcome.status === 'failed') job.fail(outcome.error);
    else if (outcome.status === 'blocked') job.fail(new Error(outcome.message));
    else job.finish();
  } catch (error) {
    job.fail(error);
  }
}

/**
 * The shared flow of every "new image for an existing Image" button (spec #252, #288, #289, #291): check the
 * Image may be used, confirm when a new image is already pending, start a job (progress and cancel on the
 * Image's overlay), run `produce`, and leave errors on the overlay until dismissed. Never throws.
 * Path: src/components/aiImage/runImageJob.ts
 */
import { useProjectStore } from '../../store/projectStore.ts';
import {
  getImageNode,
  imageLockReason,
  imageScopeKey,
  isImageJobRunning,
  startImageJob,
  type ImageOutcome,
  type ImageRef,
} from '../../aiImages/index.ts';
import type { NeuroNode } from '../../types/index.ts';
import { askReplacePendingImage } from './pendingImageDialogState.ts';

/** Whether the Image qualifies (`qualifies`), is not locked and has no job running. */
export function canRequestImageJob({ scope, nodeId }: ImageRef, qualifies: (node: NeuroNode | undefined) => boolean): boolean {
  const state = useProjectStore.getState();
  return qualifies(getImageNode(state, scope, nodeId)) && !imageLockReason(state, scope, nodeId) && !isImageJobRunning(imageScopeKey(scope, nodeId));
}

/**
 * Starts the job. Returns false when nothing was started (not allowed, or declined at the question); the
 * job itself runs in the background.
 */
export async function runImageJob(
  ref: ImageRef,
  qualifies: (node: NeuroNode | undefined) => boolean,
  produce: (signal: AbortSignal) => Promise<ImageOutcome | { status: string }>
): Promise<boolean> {
  if (!canRequestImageJob(ref, qualifies)) return false;
  if (getImageNode(useProjectStore.getState(), ref.scope, ref.nodeId)?.data.pendingImage && !(await askReplacePendingImage())) return false;
  const job = startImageJob(imageScopeKey(ref.scope, ref.nodeId));
  if (!job) return false;
  void (async () => {
    try {
      const outcome = (await produce(job.signal)) as ImageOutcome;
      if (outcome.status === 'failed') job.fail(outcome.error);
      else if (outcome.status === 'blocked') job.fail(new Error(outcome.message));
      else job.finish();
    } catch (error) {
      job.fail(error);
    }
  })();
  return true;
}

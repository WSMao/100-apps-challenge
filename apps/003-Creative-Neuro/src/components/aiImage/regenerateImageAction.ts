/**
 * "Regenerate" on an Image, as the buttons run it (spec #252, #288): the shared image job (`runImageJob`) with
 * the image service's `generate` from the Image's remembered description and settings.
 * Path: src/components/aiImage/regenerateImageAction.ts
 */
import { getImageService } from '../../ai/aiServices.ts';
import { canRegenerateImage, regenerateImage, type ImageScope } from '../../aiImages/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { canRequestImageJob, runImageJob } from './runImageJob.ts';

/** Whether the "Regenerate" button is offered for this Image: AI-generated, not locked, none running. */
export const canRequestRegenerate = (scope: ImageScope, nodeId: string): boolean => canRequestImageJob({ scope, nodeId }, canRegenerateImage);

export async function requestRegenerateImage(scope: ImageScope, nodeId: string): Promise<void> {
  await runImageJob({ scope, nodeId }, canRegenerateImage, (signal) =>
    regenerateImage({ service: getImageService(), store: useProjectStore, scope, nodeId, signal })
  );
}

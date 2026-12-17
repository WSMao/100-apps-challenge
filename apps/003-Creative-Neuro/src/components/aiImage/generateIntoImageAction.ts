/**
 * "Generate with AI" into an Image inside a Diagram or MindMap that already shows a picture (spec #252, #291):
 * the shared image job (`runImageJob`), so the result is a pending new image to compare, like regenerate.
 * Path: src/components/aiImage/generateIntoImageAction.ts
 */
import { getImageService } from '../../ai/aiServices.ts';
import type { ImageGenerationRequest } from '../../ai/image/index.ts';
import { canEditImage, generateImageIntoNode, getImageNode, type ImageScope } from '../../aiImages/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { runImageJob } from './runImageJob.ts';

/** Whether the Image already shows a picture (so a generated one must not replace it directly). */
export const imageHasPicture = (scope: ImageScope, nodeId: string): boolean =>
  canEditImage(getImageNode(useProjectStore.getState(), scope, nodeId));

export async function requestGenerateIntoImage(scope: ImageScope, nodeId: string, request: ImageGenerationRequest): Promise<boolean> {
  return runImageJob({ scope, nodeId }, canEditImage, (signal) =>
    generateImageIntoNode({ service: getImageService(), store: useProjectStore, scope, nodeId, request, signal })
  );
}

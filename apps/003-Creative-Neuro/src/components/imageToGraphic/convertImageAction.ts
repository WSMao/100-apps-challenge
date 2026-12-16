/**
 * Starting a conversion from the UI (#305, spec #253): the context menu calls this. Never throws; the result
 * lands in the job registry, which the Image's overlay shows.
 * Path: src/components/imageToGraphic/convertImageAction.ts
 */
import { getRecognizer } from '../../ai/aiServices.ts';
import type { RecognitionTarget } from '../../ai/recognition/types.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { retryImageConversion, runImageConversion } from '../../imageToGraphic/index.ts';

export function requestConvertImage(imageId: string, target: RecognitionTarget): void {
  void runImageConversion({ store: useProjectStore, imageId, target, recognizer: getRecognizer() }).catch(() => undefined);
}

/** Runs a failed conversion of the Image again (#308). */
export function requestRetryConversion(imageId: string): void {
  void retryImageConversion({ store: useProjectStore, imageId, recognizer: getRecognizer() }).catch(() => undefined);
}

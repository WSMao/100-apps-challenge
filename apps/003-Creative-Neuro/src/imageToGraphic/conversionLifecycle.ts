/**
 * Retry, and ending a conversion when its Image goes away (spec #253, #308). UI-free.
 * Path: src/imageToGraphic/conversionLifecycle.ts
 *
 * Jobs live in memory only (conversionJobs.ts), so a page reload already leaves no job behind; the Image is as it was.
 * Moving or resizing the Image never touches a job: it is keyed by the Image's id and only its existence matters.
 */
import type { CanvasToolStore } from '../canvasTools/index.ts';
import { conversionJobImageIds, discardConversionJob, getConversionJob } from './conversionJobs.ts';
import { runImageConversion, type ConversionOutcome, type RunImageConversionArgs } from './convertImage.ts';

/** Runs the failed conversion of the Image again with the same target. Blocked when the Image has no failed conversion. */
export function retryImageConversion(args: Omit<RunImageConversionArgs, 'target'>): Promise<ConversionOutcome> {
  const job = getConversionJob(args.imageId);
  if (job?.status !== 'failed') return Promise.resolve({ status: 'blocked', message: `"${args.imageId}" has no failed conversion to retry` });
  return runImageConversion({ ...args, target: job.target });
}

/**
 * Cancels the job of every Image that is deleted (a running recognizer call is aborted; a converted result or an error is
 * dropped). Returns the function that stops watching. Install once for the app.
 */
export function watchConversionImages(store: Pick<CanvasToolStore, 'subscribe' | 'getState'>): () => void {
  return store.subscribe((state) => {
    for (const id of conversionJobImageIds()) if (!state.nodes[id]) discardConversionJob(id);
  });
}

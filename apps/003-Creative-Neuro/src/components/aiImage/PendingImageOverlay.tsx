/**
 * What an Image shows about an AI job and its pending new image (spec #252, #288), one component for the
 * Page's `ImageNode` and, later, Images inside a Diagram or MindMap (#291):
 * - while a job runs: a "generating" cover with Cancel;
 * - after a failure: the error with Dismiss;
 * - with a pending new image: the new image offset a little (right and down) over the original, the done
 *   mark, and a "Compare" button that opens the side-by-side dialog.
 * Path: src/components/aiImage/PendingImageOverlay.tsx
 *
 * Render it inside the Image's `relative` box (`overflow-visible`); it takes no clicks except on its buttons.
 */
import React from 'react';
import { CircleCheck, Columns2, Loader2, X } from 'lucide-react';
import type { PendingImage } from '../../types/index.ts';
import { useMessages } from '../../i18n/index.ts';
import { cancelImageJob, dismissImageJob, imageScopeKey, useImageJob, type ImageScope } from '../../aiImages/index.ts';
import { useAssetUrl } from './useAssetUrl.ts';
import { aiImageErrorNotice } from './aiImageErrorNotice.ts';
import { openCompareImagesDialog } from './pendingImageDialogState.ts';

/** How far the pending image is offset from the original, in px (both axes). */
export const PENDING_IMAGE_OFFSET = 14;

export const PendingImageOverlay: React.FC<{
  scope: ImageScope;
  nodeId: string;
  pendingImage?: PendingImage;
  width: number;
  height: number;
  isDark: boolean;
}> = ({ scope, nodeId, pendingImage, width, height, isDark }) => {
  const m = useMessages();
  const key = imageScopeKey(scope, nodeId);
  const job = useImageJob(key);
  const pendingUrl = useAssetUrl(pendingImage?.assetId);
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  const panel = `nodrag nopan pointer-events-auto rounded-lg shadow-lg ${isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-800'}`;

  return (
    <>
      {pendingImage && (
        <div
          className="absolute z-20 pointer-events-none"
          style={{ left: PENDING_IMAGE_OFFSET, top: PENDING_IMAGE_OFFSET, width, height }}
          data-testid={`pending-image-${nodeId}`}
        >
          <div
            className={`w-full h-full rounded-xl overflow-hidden border-2 border-emerald-400 shadow-xl flex items-center justify-center ${
              isDark ? 'bg-slate-900' : 'bg-white'
            }`}
          >
            {pendingUrl && (
              <img src={pendingUrl} alt="" draggable={false} className="w-full h-full object-contain select-none" data-testid={`pending-image-img-${nodeId}`} />
            )}
          </div>
          <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white shadow" data-testid={`pending-image-done-${nodeId}`}>
            <CircleCheck className="w-3.5 h-3.5" />
            {m.aiImagePending.newImageReady}
          </div>
          <button
            type="button"
            title={m.aiImagePending.compareTitle}
            onMouseDown={stop}
            onClick={(event) => {
              stop(event);
              openCompareImagesDialog({ scope, nodeId });
            }}
            className="nodrag nopan pointer-events-auto absolute right-2 bottom-2 flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow cursor-pointer hover:bg-indigo-500"
            data-testid={`pending-image-compare-${nodeId}`}
          >
            <Columns2 className="w-3.5 h-3.5" />
            {m.aiImagePending.compare}
          </button>
        </div>
      )}

      {job?.status === 'running' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-slate-950/40 pointer-events-none" data-testid={`image-job-progress-${nodeId}`}>
          <div className={`${panel} flex items-center gap-2 px-3 py-2 text-xs font-medium`}>
            <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
            {m.aiImagePending.generating}
            <button
              type="button"
              onMouseDown={stop}
              onClick={(event) => {
                stop(event);
                cancelImageJob(key);
              }}
              className={`ml-1 rounded-md px-2 py-0.5 cursor-pointer ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`}
              data-testid={`image-job-cancel-${nodeId}`}
            >
              {m.aiImagePending.cancel}
            </button>
          </div>
        </div>
      )}

      {job?.status === 'failed' && (
        <div className="absolute inset-x-0 bottom-0 z-30 flex justify-center p-2 pointer-events-none" data-testid={`image-job-error-${nodeId}`}>
          <div className={`${panel} flex items-start gap-2 px-3 py-2 text-xs text-rose-600`} role="alert">
            <span>{aiImageErrorNotice(job.error, m).text}</span>
            <button
              type="button"
              title={m.aiImagePending.dismiss}
              aria-label={m.aiImagePending.dismiss}
              onMouseDown={stop}
              onClick={(event) => {
                stop(event);
                dismissImageJob(key);
              }}
              className="cursor-pointer"
              data-testid={`image-job-dismiss-${nodeId}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

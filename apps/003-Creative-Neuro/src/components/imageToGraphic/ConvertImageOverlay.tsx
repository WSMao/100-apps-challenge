/**
 * What an Image shows about its conversion to a Diagram (#305, spec #253). Page Images only.
 * Path: src/components/imageToGraphic/ConvertImageOverlay.tsx
 *
 * - converting: a cover with a spinner and Cancel;
 * - converted: a "Converted" badge and a Preview button that opens the side-by-side dialog;
 * - failed (#308): an error icon (hover shows the full reason; the reason is also shown as text), Retry and Dismiss; the Image stays as it was.
 * Render it inside the Image's `relative` box next to `PendingImageOverlay`; it takes no clicks except on its buttons.
 */
import React from 'react';
import { CircleAlert, CircleCheck, Columns2, Loader2, RotateCw, X } from 'lucide-react';
import { useMessages } from '../../i18n/index.ts';
import { cancelConversionJob, discardConversionJob, useConversionJob } from '../../imageToGraphic/index.ts';
import { convertErrorNotice } from './convertErrorNotice.ts';
import { openConvertPreview } from './convertPreviewState.ts';
import { requestRetryConversion } from './convertImageAction.ts';

export const ConvertImageOverlay: React.FC<{ nodeId: string; isDark: boolean }> = ({ nodeId, isDark }) => {
  const m = useMessages();
  const job = useConversionJob(nodeId);
  if (!job) return null;
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  const panel = `nodrag nopan pointer-events-auto rounded-lg shadow-lg ${isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-800'}`;
  const small = `ml-1 rounded-md px-2 py-0.5 cursor-pointer ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`;

  if (job.status === 'converting') {
    return (
      <div className="absolute inset-0 z-30 flex items-center justify-center rounded-xl bg-slate-950/40 pointer-events-none" data-testid={`convert-image-progress-${nodeId}`}>
        <div className={`${panel} flex items-center gap-2 px-3 py-2 text-xs font-medium`}>
          <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
          {m.aiImageConvert.converting}
          <button
            type="button"
            onMouseDown={stop}
            onClick={(event) => {
              stop(event);
              cancelConversionJob(nodeId);
            }}
            className={small}
            data-testid={`convert-image-cancel-${nodeId}`}
          >
            {m.aiImageConvert.cancel}
          </button>
        </div>
      </div>
    );
  }

  if (job.status === 'converted') {
    return (
      <div className="absolute inset-0 z-30 pointer-events-none rounded-xl ring-2 ring-emerald-400" data-testid={`convert-image-done-${nodeId}`}>
        <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white shadow">
          <CircleCheck className="w-3.5 h-3.5" />
          {m.aiImageConvert.converted}
        </div>
        <button
          type="button"
          title={m.aiImageConvert.previewTitle}
          onMouseDown={stop}
          onClick={(event) => {
            stop(event);
            openConvertPreview(nodeId);
          }}
          className="nodrag nopan pointer-events-auto absolute right-2 bottom-8 flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow cursor-pointer hover:bg-indigo-500"
          data-testid={`convert-image-preview-${nodeId}`}
        >
          <Columns2 className="w-3.5 h-3.5" />
          {m.aiImageConvert.preview}
        </button>
      </div>
    );
  }

  const reason = convertErrorNotice(job.error, m).text;
  return (
    <div className="absolute inset-x-0 bottom-0 z-30 flex justify-center p-2 pointer-events-none" data-testid={`convert-image-error-${nodeId}`}>
      <div className={`${panel} flex items-center gap-1.5 px-2 py-1.5 text-xs`} role="alert">
        <span title={reason} aria-label={reason} className="flex items-center gap-1 text-rose-600 cursor-help pointer-events-auto" data-testid={`convert-image-error-icon-${nodeId}`} data-reason={reason}>
          <CircleAlert className="w-4 h-4" />
          <span className="max-w-[220px] truncate">{reason}</span>
        </span>
        <button
          type="button"
          title={m.aiImageConvert.retryTitle}
          onMouseDown={stop}
          onClick={(event) => {
            stop(event);
            requestRetryConversion(nodeId);
          }}
          className={`${small} flex items-center gap-1`}
          data-testid={`convert-image-retry-${nodeId}`}
        >
          <RotateCw className="w-3 h-3" />
          {m.aiImageConvert.retry}
        </button>
        <button
          type="button"
          title={m.aiImageConvert.dismiss}
          aria-label={m.aiImageConvert.dismiss}
          onMouseDown={stop}
          onClick={(event) => {
            stop(event);
            discardConversionJob(nodeId);
          }}
          className="cursor-pointer"
          data-testid={`convert-image-dismiss-${nodeId}`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

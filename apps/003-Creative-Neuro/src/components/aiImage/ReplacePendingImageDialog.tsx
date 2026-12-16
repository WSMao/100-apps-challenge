/**
 * "A new image is pending, regenerate?" (spec #252, #288): asked before a second regenerate (or edit with AI, #289)
 * would replace an undecided new image. Confirm replaces it; cancel keeps it.
 * Path: src/components/aiImage/ReplacePendingImageDialog.tsx
 */
import React from 'react';
import { useProjectStore } from '../../store/projectStore.ts';
import { useMessages } from '../../i18n/index.ts';
import { useReplacePendingQuestion } from './pendingImageDialogState.ts';

export const ReplacePendingImageDialog: React.FC = () => {
  const question = useReplacePendingQuestion();
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  if (!question) return null;

  const button = 'px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer';
  return (
    <div
      className="fixed inset-0 z-[2000000] flex items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="replace-pending-title"
      data-testid="replace-pending-dialog"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') question.answer(false);
      }}
    >
      <div className={`max-w-sm w-[calc(100%-32px)] rounded-2xl p-6 shadow-2xl ${isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'}`}>
        <h2 id="replace-pending-title" className="text-base font-semibold">
          {m.aiImagePending.confirmTitle}
        </h2>
        <p className={`mt-2 text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{m.aiImagePending.confirmText}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => question.answer(false)}
            className={`${button} ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="replace-pending-cancel"
          >
            {m.aiImagePending.confirmCancel}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => question.answer(true)}
            className={`${button} bg-indigo-600 hover:bg-indigo-500 text-white`}
            data-testid="replace-pending-confirm"
          >
            {m.aiImagePending.confirmRegenerate}
          </button>
        </div>
      </div>
    </div>
  );
};

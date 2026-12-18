/**
 * "Save before leaving?" for a draft with content (#137, #171): save (⌘S flow), don't save (it stays a
 * draft), or cancel. It can be asked from any window (e.g. switching projects in the Workspace
 * window, z-[999999]) and needs an answer, so it sits above every other layer (#210).
 */

import React from 'react';
import { useLeaveQuestion } from '../../workspace/leaveDraftQuestion.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { useMessages } from '../../i18n/index.ts';

export const LeaveDraftDialog: React.FC = () => {
  const question = useLeaveQuestion();
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  if (!question) return null;

  const button = 'px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer';
  return (
    <div
      className="fixed inset-0 z-[2000000] flex items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leave-draft-title"
      data-testid="leave-draft-dialog"
      onKeyDown={(event) => event.key === 'Escape' && question.answer('cancel')}
    >
      <div
        className={`max-w-sm w-[calc(100%-32px)] rounded-2xl p-6 shadow-2xl ${
          isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        <h2 id="leave-draft-title" className="text-base font-semibold">
          {m.files.leaveTitle(question.projectName)}
        </h2>
        <p className={`mt-2 text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {m.files.leaveText}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => question.answer('cancel')}
            className={`${button} ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="leave-draft-cancel"
          >
            {m.files.cancel}
          </button>
          <button
            type="button"
            onClick={() => question.answer('discard')}
            className={`${button} ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`}
            data-testid="leave-draft-discard"
          >
            {m.files.dontSave}
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => question.answer('save')}
            className={`${button} bg-indigo-600 hover:bg-indigo-500 text-white`}
            data-testid="leave-draft-save"
          >
            {m.files.save}
          </button>
        </div>
      </div>
    </div>
  );
};

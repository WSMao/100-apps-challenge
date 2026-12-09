/**
 * Full-screen notice shown while this tab's project is being edited in another tab (#135).
 * The tab takes over automatically once the other tab closes or switches away.
 */

import React from 'react';
import { getProjectTabs, useProjectTabStatus } from '../../workspace/projectTabs.ts';
import { useProjectStore } from '../../store/projectStore.ts';

export const ProjectTabGate: React.FC = () => {
  const status = useProjectTabStatus();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  if (status.kind !== 'blocked') return null;

  const switchToOwner = () => {
    void getProjectTabs().then((tabs) => tabs.requestFocus(status.projectId));
  };
  const startNewDraft = () => {
    void getProjectTabs().then((tabs) => tabs.createProject('untitled'));
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm"
      data-testid="project-open-elsewhere"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-open-elsewhere-title"
    >
      <div
        className={`max-w-sm w-[calc(100%-32px)] rounded-2xl p-6 shadow-2xl ${
          isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        <h2 id="project-open-elsewhere-title" className="text-base font-semibold">
          「{status.projectName}」已在其他分頁開啟
        </h2>
        <p className={`mt-2 text-sm ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          同一個專案一次只能在一個分頁編輯。關閉另一個分頁後，這裡會自動接手。
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={switchToOwner}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer"
            data-testid="project-open-elsewhere-switch"
          >
            切換到該分頁
          </button>
          <button
            type="button"
            onClick={startNewDraft}
            className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${
              isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'
            }`}
            data-testid="project-open-elsewhere-new"
          >
            在這個分頁開新專案
          </button>
        </div>
        <p className={`mt-3 text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
          若瀏覽器沒有自動切換，請手動切到該分頁。
        </p>
      </div>
    </div>
  );
};

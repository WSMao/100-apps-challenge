/** The notice after unsynced edits were saved as a Conflict copy (#325), with a button to open the copy. */

import React from 'react';
import { X } from 'lucide-react';
import { useObservable } from '../../utils/observableValue.ts';
import { conflictNotice, clearConflictNotice } from '../../workspace/conflictNotice.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { useMessages } from '../../i18n/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';

export const ConflictNotices: React.FC = () => {
  const notice = useObservable(conflictNotice);
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const openProjectId = useProjectStore((s) => s.project.id);
  if (!notice) return null;
  const text = notice.reason === 'newer-cloud' ? m.cloudSync.conflict.newerCloud(notice.copyName) : m.cloudSync.conflict.orphaned(notice.copyName);
  const openCopy = async () => {
    clearConflictNotice();
    await (await getProjectTabs()).openProject(notice.copyId);
  };
  return (
    <div className="fixed top-28 left-1/2 -translate-x-1/2 z-[900] w-max max-w-[calc(100%-32px)]">
      <div
        role="status"
        data-testid="conflict-notice"
        data-reason={notice.reason}
        className={`flex items-center gap-3 rounded-xl px-4 py-2 text-sm shadow-lg ${
          isDark ? 'bg-amber-900/90 text-amber-50' : 'bg-amber-50 text-amber-900 border border-amber-200'
        }`}
      >
        <span>{text}</span>
        {openProjectId !== notice.copyId && (
          <button
            type="button"
            onClick={() => void openCopy()}
            data-testid="conflict-notice-open"
            className="shrink-0 rounded-lg px-3 py-1 font-medium bg-amber-500/30 hover:bg-amber-500/50 cursor-pointer"
          >
            {m.cloudSync.conflict.openCopy}
          </button>
        )}
        <button
          type="button"
          onClick={clearConflictNotice}
          aria-label={m.cloudSync.conflict.dismiss}
          className="shrink-0 p-1 rounded-lg hover:bg-amber-500/20 cursor-pointer"
          data-testid="conflict-notice-dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

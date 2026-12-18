/**
 * ⌘S / ⌘O for local project files (#136) and the notices about saving problems (#127).
 */

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { db } from '../../db/index.ts';
import { saveProblem as saveProblemState } from '../../db/storageHealth.ts';
import { useObservable } from '../../utils/observableValue.ts';
import { storageNotices } from '../../workspace/storageNotices.ts';
import { getProjectFiles, useProjectFileStatus } from '../../workspace/projectFiles.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { notify } from '../../workspace/notify.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { messages, useMessages } from '../../i18n/index.ts';

/** ⌘S saves (asking where for a draft), ⌘O opens a local `.neuro.json`. Works while typing too. */
export const ProjectFileShortcuts: React.FC = () => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== 's' && key !== 'o') return;
      event.preventDefault();
      event.stopPropagation();
      void (async () => {
        if (key === 'o') return confirmLeavingCurrentProject(); // #137
        // Nothing to save while this tab's project was just deleted (#172).
        return (await getProjectTabs()).getStatus().kind === 'editing';
      })()
        .then((proceed) => (proceed ? getProjectFiles() : null))
        .then((files) => (files ? (key === 's' ? files.save() : files.open()) : null))
        .then((result) => {
          if (result === 'not-ready') notify(messages().files.noProjectYet);
        });
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
  return null;
};

interface Notice {
  id: string;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
}

/**
 * Saving problems, stacked in one place above the canvas (#127, #136): the master file cannot be
 * written (lost permission, failed write), the browser copy cannot be saved, or the browser cannot
 * keep projects at all.
 */
export const SaveNotices: React.FC = () => {
  const fileStatus = useProjectFileStatus();
  const m = useMessages();
  const saveProblem = useObservable(saveProblemState);
  const [unavailableDismissed, setUnavailableDismissed] = useState(false);
  const isDark = useProjectStore((s) => s.themeMode === 'dark');

  const saveAsFile = () => void getProjectFiles().then((files) => files.save());
  const notices: Notice[] = [];

  if (fileStatus.kind !== 'idle') {
    notices.push({
      id: 'project-file-status',
      text:
        fileStatus.kind === 'needs-reconnect'
          ? m.files.needsReconnect(fileStatus.fileName)
          : m.files.cannotWrite(fileStatus.fileName, fileStatus.message),
      actionLabel: fileStatus.kind === 'needs-reconnect' ? m.files.reconnect : m.files.retry,
      onAction: () => void getProjectFiles().then((files) => files.reconnect()),
    });
  }
  for (const notice of storageNotices({ persistent: db.persistent, saveProblem, unavailableDismissed })) {
    notices.push({
      id: notice.id,
      text: notice.text,
      actionLabel: notice.action ? m.files.saveAsFile : undefined,
      onAction: notice.action ? saveAsFile : undefined,
      onDismiss: notice.dismissible ? () => setUnavailableDismissed(true) : undefined,
    });
  }
  if (notices.length === 0) return null;

  return (
    <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[900] flex flex-col gap-2 w-max max-w-[calc(100%-32px)]">
      {notices.map((notice) => (
        <div
          key={notice.id}
          role="status"
          data-testid={notice.id === 'project-file-status' ? 'project-file-status' : `save-notice-${notice.id}`}
          className={`flex items-center gap-3 rounded-xl px-4 py-2 text-sm shadow-lg ${
            isDark ? 'bg-amber-900/90 text-amber-50' : 'bg-amber-50 text-amber-900 border border-amber-200'
          }`}
        >
          <span>{notice.text}</span>
          {notice.onAction && (
            <button
              type="button"
              onClick={notice.onAction}
              className="shrink-0 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
              data-testid={notice.id === 'project-file-status' ? 'project-file-reconnect' : `save-notice-action-${notice.id}`}
            >
              {notice.actionLabel}
            </button>
          )}
          {notice.onDismiss && (
            <button
              type="button"
              onClick={notice.onDismiss}
              aria-label={m.files.dismiss}
              className="shrink-0 p-1 rounded-lg hover:bg-amber-500/20 cursor-pointer"
              data-testid={`save-notice-dismiss-${notice.id}`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};

/**
 * ⌘S / ⌘O and the write-back status banner for local project files (#136).
 */

import React, { useEffect } from 'react';
import { getProjectFiles, useProjectFileStatus } from '../../workspace/projectFiles.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { notify } from '../../workspace/notify.ts';

/** ⌘S saves (asking where for a draft), ⌘O opens a local `.neuro.json`. Works while typing too. */
export const ProjectFileShortcuts: React.FC = () => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key !== 's' && key !== 'o') return;
      event.preventDefault();
      event.stopPropagation();
      void getProjectFiles()
        .then((files) => (key === 's' ? files.save() : files.open()))
        .then((result) => {
          if (result === 'not-ready') notify('這個分頁還沒有開啟專案');
        });
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
  return null;
};

/** Shown when the master file cannot be written: lost permission or a failed write. */
export const ProjectFileStatusBanner: React.FC = () => {
  const status = useProjectFileStatus();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  if (status.kind === 'idle') return null;

  const text =
    status.kind === 'needs-reconnect'
      ? `需要重新授權才能寫入「${status.fileName}」。編輯會先保存在瀏覽器中。`
      : `無法寫入「${status.fileName}」：${status.message}`;
  const action = status.kind === 'needs-reconnect' ? '重新連接' : '重試';

  return (
    <div
      role="status"
      data-testid="project-file-status"
      className={`fixed top-16 left-1/2 -translate-x-1/2 z-[900] flex items-center gap-3 max-w-[calc(100%-32px)] rounded-xl px-4 py-2 text-sm shadow-lg ${
        isDark ? 'bg-amber-900/90 text-amber-50' : 'bg-amber-50 text-amber-900 border border-amber-200'
      }`}
    >
      <span>{text}</span>
      <button
        type="button"
        onClick={() => void getProjectFiles().then((files) => files.reconnect())}
        className="shrink-0 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
        data-testid="project-file-reconnect"
      >
        {action}
      </button>
    </div>
  );
};

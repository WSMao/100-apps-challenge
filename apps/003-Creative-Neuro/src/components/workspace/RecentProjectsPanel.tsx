/**
 * "最近開啟" in the Workspace window (#138): the 10 most recently opened projects, shown as Workspace
 * rows (#174). A local-file entry reopens its file (asking for permission when needed); a moved or
 * deleted file is flagged and can be removed from the list.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { db } from '../../db/index.ts';
import { listRecentProjects, removeRecentProject } from '../../workspace/recentProjects.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { getHomeFolder } from '../../workspace/homeFolder.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { openProjectInNewTab } from '../../workspace/workspaceNavigation.ts';
import { recentRow, savedPathOf, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { ProjectRow } from './ProjectRow.tsx';

interface RecentProjectsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  onOpened: () => void;
}

const resolvePathOf = (projectId: string) => async () =>
  savedPathOf(db, projectId, await (await getHomeFolder()).getHandleForPicker());

export const RecentProjectsPanel: React.FC<RecentProjectsPanelProps> = ({ isDark, currentProjectId, onOpened }) => {
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const [missing, setMissing] = useState<Set<string>>(new Set());

  const refresh = useCallback(() => {
    void (async () => {
      // Without the File System Access API local files can't be reopened: list drafts only (#133).
      const canOpenFiles = typeof (window as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function';
      const list = (await listRecentProjects(db)).filter((r) => canOpenFiles || r.locationKind !== 'file');
      setRows(list.map((r) => recentRow(r, currentProjectId)));
    })();
  }, [currentProjectId]);
  useEffect(refresh, [refresh]);

  const open = async (projectId: string, newTab: boolean) => {
    if (newTab) {
      // ⌘/Ctrl + click (#141): a file project is re-read from its file first (#168).
      const staged = await (await getProjectFiles()).stageRecent(projectId);
      if (staged) openProjectInNewTab(staged);
      else setMissing((prev) => new Set(prev).add(projectId));
      return;
    }
    if (projectId === currentProjectId) {
      onOpened();
      return;
    }
    if (!(await confirmLeavingCurrentProject())) return; // #137
    const result = await (await getProjectFiles()).openRecent(projectId);
    if (result === 'missing') setMissing((prev) => new Set(prev).add(projectId));
    else if (result === 'opened') onOpened();
  };

  const remove = async (projectId: string) => {
    await removeRecentProject(db, projectId);
    refresh();
  };

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <section data-testid="recent-projects-panel" aria-labelledby="recent-projects-title" className="space-y-2">
      <h4 id="recent-projects-title" className="text-sm font-semibold px-1">
        最近開啟
      </h4>
      {rows.length === 0 && (
        <p className={`text-xs px-1 py-2 ${muted}`} data-testid="recent-empty">
          還沒有最近開啟的專案。開啟或新增專案後會出現在這裡。
        </p>
      )}
      <ul
        role="listbox"
        aria-labelledby="recent-projects-title"
        className={`divide-y rounded-2xl border overflow-hidden ${rows.length === 0 ? 'hidden' : ''} ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}
      >
        {rows.map((row) => {
          const projectId = row.projectId!;
          const isMissing = missing.has(projectId);
          return (
            <ProjectRow
              key={row.key}
              row={row}
              isDark={isDark}
              testId={`recent-item-${projectId}`}
              onOpen={(newTab) => void open(projectId, newTab)}
              resolvePath={row.location === 'file' ? resolvePathOf(projectId) : undefined}
              warning={isMissing ? '找不到檔案（可能已被移動或刪除）' : undefined}
              actions={
                isMissing && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void remove(projectId);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    aria-label={`從最近開啟移除「${row.name}」`}
                    title="從最近開啟移除"
                    className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                    data-testid={`recent-remove-${projectId}`}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )
              }
            />
          );
        })}
      </ul>
    </section>
  );
};

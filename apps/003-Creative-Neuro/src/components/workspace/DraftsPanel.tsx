/**
 * Draft area inside the Workspace window (#139): drafts with their deletion countdown, shown as
 * Workspace rows (#174); save as file / delete.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, Trash2 } from 'lucide-react';
import { db } from '../../db/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { listDrafts } from '../../workspace/drafts.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { confirmIfOpenElsewhere, getProjectTabs } from '../../workspace/projectTabs.ts';
import { draftRow, openedAtOf, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { ProjectRow } from './ProjectRow.tsx';

interface DraftsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  /** `newTab`: ⌘/Ctrl + click (#141). */
  onOpen: (projectId: string, newTab: boolean) => void;
}

export const DraftsPanel: React.FC<DraftsPanelProps> = ({ isDark, currentProjectId, onOpen }) => {
  const [rows, setRows] = useState<WorkspaceRow[]>([]);

  const refresh = useCallback(() => {
    void (async () => {
      const tabs = await getProjectTabs();
      const isOpen = async (projectId: string) =>
        projectId === useProjectStore.getState().project.id || (await tabs.isOpenElsewhere(projectId));
      const drafts = await listDrafts(db, { isOpen });
      setRows(await Promise.all(drafts.map(async (d) => draftRow(d, currentProjectId, await openedAtOf(db, d.id)))));
    })();
  }, [currentProjectId]);
  useEffect(refresh, [refresh]);

  const saveAsFile = async (projectId: string) => {
    const files = await getProjectFiles();
    await files.saveDraftAs(projectId);
    refresh();
  };

  /** The draft open here can be deleted too (#172): the Workspace then asks what to open next. */
  const remove = async (projectId: string, name: string) => {
    const confirmed =
      projectId === currentProjectId
        ? window.confirm(`確定要刪除目前開啟的草稿「${name}」嗎？刪除後無法復原。`)
        : await confirmIfOpenElsewhere(projectId, '這個草稿正在其他分頁開啟。確定要刪除嗎？');
    if (confirmed) await (await getProjectTabs()).deleteProject(projectId);
    refresh();
  };

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const iconButton = `p-1.5 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-700 text-slate-300' : 'hover:bg-slate-200 text-slate-600'}`;

  return (
    <section data-testid="drafts-panel" aria-labelledby="drafts-panel-title" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h4 id="drafts-panel-title" className="text-lg font-semibold">
          草稿
        </h4>
        <span className={`text-sm ${muted}`}>尚未存成檔案的專案，關閉 7 天後自動刪除</span>
      </div>

      {rows.length === 0 ? (
        <p className={`text-sm px-1 py-3 ${muted}`} data-testid="drafts-empty">
          沒有草稿。所有專案都已存成檔案。
        </p>
      ) : (
        <ul
          role="listbox"
          aria-labelledby="drafts-panel-title"
          className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}
        >
          {rows.map((row) => (
            <ProjectRow
              key={row.key}
              row={row}
              isDark={isDark}
              testId={`draft-item-${row.projectId}`}
              onOpen={(newTab) => onOpen(row.projectId!, newTab)}
              actions={
                <>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void saveAsFile(row.projectId!);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    title="存成檔案"
                    aria-label={`將「${row.name}」存成檔案`}
                    className={iconButton}
                    data-testid={`draft-save-${row.projectId}`}
                  >
                    <FileDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      void remove(row.projectId!, row.name);
                    }}
                    onDoubleClick={(event) => event.stopPropagation()}
                    title="刪除草稿"
                    aria-label={`刪除草稿「${row.name}」`}
                    className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                    data-testid={`draft-delete-${row.projectId}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
};

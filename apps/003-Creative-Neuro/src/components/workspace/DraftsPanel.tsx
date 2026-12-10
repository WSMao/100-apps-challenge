/**
 * Draft area inside the Workspace window (#139): drafts with their deletion countdown,
 * open / save as file / delete.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { FileDown, Trash2 } from 'lucide-react';
import { db } from '../../db/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { listDrafts, type DraftSummary } from '../../workspace/drafts.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { opensInNewTab } from '../../workspace/workspaceNavigation.ts';
import { confirmIfOpenElsewhere, getProjectTabs } from '../../workspace/projectTabs.ts';

interface DraftsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  /** `newTab`: ⌘/Ctrl + click (#141). */
  onOpen: (projectId: string, newTab: boolean) => void;
}

const countdownLabel = (daysLeft: number) => (daysLeft <= 1 ? '明天前刪除' : `${daysLeft} 天後刪除`);

export const DraftsPanel: React.FC<DraftsPanelProps> = ({ isDark, currentProjectId, onOpen }) => {
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);

  const refresh = useCallback(() => {
    void (async () => {
      const tabs = await getProjectTabs();
      const isOpen = async (projectId: string) =>
        projectId === useProjectStore.getState().project.id || (await tabs.isOpenElsewhere(projectId));
      setDrafts(await listDrafts(db, { isOpen }));
    })();
  }, []);
  useEffect(refresh, [refresh, currentProjectId]);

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

  return (
    <section data-testid="drafts-panel" aria-labelledby="drafts-panel-title" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h4 id="drafts-panel-title" className="text-sm font-semibold">
          草稿
        </h4>
        <span className={`text-xs ${muted}`}>尚未存成檔案的專案，關閉 7 天後自動刪除</span>
      </div>

      {drafts.length === 0 ? (
        <p className={`text-xs px-1 py-3 ${muted}`} data-testid="drafts-empty">
          沒有草稿。所有專案都已存成檔案。
        </p>
      ) : (
        <ul className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}>
          {drafts.map((d) => {
            const isCurrent = d.id === currentProjectId;
            return (
              <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3" data-testid={`draft-item-${d.id}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-sm truncate">{d.name}</span>
                    {isCurrent && (
                      <span className="text-[11px] bg-indigo-600 text-white font-semibold px-2 py-0.5 rounded-full">目前開啟</span>
                    )}
                  </div>
                  <div
                    className={`text-xs mt-0.5 ${!d.open && d.daysLeft <= 1 ? 'text-rose-400' : muted}`}
                    data-testid={`draft-countdown-${d.id}`}
                  >
                    {d.open ? (isCurrent ? '開啟中' : '其他分頁開啟中') : countdownLabel(d.daysLeft)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!isCurrent && (
                    <button
                      type="button"
                      onClick={(event) => onOpen(d.id, opensInNewTab(event))}
                      title="點擊在這個分頁開啟；⌘／Ctrl + 點擊開新分頁"
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      data-testid={`draft-open-${d.id}`}
                    >
                      開啟
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void saveAsFile(d.id)}
                    title="存成檔案"
                    aria-label={`將「${d.name}」存成檔案`}
                    className={`p-1.5 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'}`}
                    data-testid={`draft-save-${d.id}`}
                  >
                    <FileDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(d.id, d.name)}
                    title="刪除草稿"
                    aria-label={`刪除草稿「${d.name}」`}
                    className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg cursor-pointer"
                    data-testid={`draft-delete-${d.id}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

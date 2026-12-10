/**
 * "最近開啟" in the Workspace window (#138): the 10 most recently opened projects. A local-file
 * entry reopens its file (asking for permission when needed); a moved or deleted file is flagged and
 * can be removed from the list.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { db } from '../../db/index.ts';
import { listRecentProjects, removeRecentProject, type RecentProject } from '../../workspace/recentProjects.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { openProjectInNewTab, opensInNewTab } from '../../workspace/workspaceNavigation.ts';

interface RecentProjectsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  onOpened: () => void;
}

export const RecentProjectsPanel: React.FC<RecentProjectsPanelProps> = ({ isDark, currentProjectId, onOpened }) => {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [missing, setMissing] = useState<Set<string>>(new Set());
  const [openElsewhere, setOpenElsewhere] = useState<Set<string>>(new Set());

  const refresh = useCallback(() => {
    void (async () => {
      // Without the File System Access API local files can't be reopened: list drafts only (#133).
      const canOpenFiles = typeof (window as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function';
      const list = (await listRecentProjects(db)).filter((r) => canOpenFiles || r.locationKind !== 'file');
      const tabs = await getProjectTabs();
      const elsewhere = new Set<string>();
      for (const r of list) if (await tabs.isOpenElsewhere(r.id)) elsewhere.add(r.id);
      setRecent(list);
      setOpenElsewhere(elsewhere);
    })();
  }, []);
  useEffect(refresh, [refresh, currentProjectId]);

  const open = async (projectId: string, event: React.MouseEvent) => {
    if (opensInNewTab(event)) {
      // ⌘/Ctrl + click (#141): a file project is re-read from its file first (#168).
      const staged = await (await getProjectFiles()).stageRecent(projectId);
      if (staged) openProjectInNewTab(staged);
      else setMissing((prev) => new Set(prev).add(projectId));
      return;
    }
    if (projectId === currentProjectId) return;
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
      {recent.length === 0 && (
        <p className={`text-xs px-1 py-2 ${muted}`} data-testid="recent-empty">
          還沒有最近開啟的專案。開啟或新增專案後會出現在這裡。
        </p>
      )}
      <ul className={`divide-y rounded-2xl border overflow-hidden ${recent.length === 0 ? 'hidden' : ''} ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}>
        {recent.map((r) => {
          const isCurrent = r.id === currentProjectId;
          const isMissing = missing.has(r.id);
          return (
            <li key={r.id} className="flex items-center gap-2" data-testid={`recent-item-${r.id}`}>
              <button
                type="button"
                onClick={(event) => void open(r.id, event)}
                title="點擊在這個分頁開啟；⌘／Ctrl + 點擊開新分頁"
                className={`flex-1 min-w-0 text-left px-4 py-2.5 ${isCurrent ? 'cursor-default' : isDark ? 'hover:bg-slate-800/50 cursor-pointer' : 'hover:bg-slate-50 cursor-pointer'}`}
                data-testid={`recent-open-${r.id}`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm truncate">{r.name}</span>
                  {isCurrent && (
                    <span className="text-[11px] bg-indigo-600 text-white font-semibold px-2 py-0.5 rounded-full">目前開啟</span>
                  )}
                  {!isCurrent && openElsewhere.has(r.id) && (
                    <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${isDark ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-700'}`} data-testid={`recent-elsewhere-${r.id}`}>
                      其他分頁開啟中
                    </span>
                  )}
                </div>
                <div className={`text-xs mt-0.5 flex items-center gap-1 ${isMissing ? 'text-rose-400' : muted}`}>
                  {r.locationKind === 'file' && <FileText className="w-3 h-3 shrink-0" />}
                  <span className="truncate" data-testid={`recent-location-${r.id}`}>
                    {isMissing ? '找不到檔案（可能已被移動或刪除）' : r.locationKind === 'file' ? r.fileName ?? '本機檔案' : '草稿'}
                  </span>
                </div>
              </button>
              {isMissing && (
                <button
                  type="button"
                  onClick={() => void remove(r.id)}
                  aria-label={`從最近開啟移除「${r.name}」`}
                  title="從最近開啟移除"
                  className="mr-3 p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                  data-testid={`recent-remove-${r.id}`}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

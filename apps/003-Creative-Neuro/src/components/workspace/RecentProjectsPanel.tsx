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

interface RecentProjectsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  onOpened: () => void;
}

export const RecentProjectsPanel: React.FC<RecentProjectsPanelProps> = ({ isDark, currentProjectId, onOpened }) => {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [missing, setMissing] = useState<Set<string>>(new Set());

  const refresh = useCallback(() => {
    void listRecentProjects(db).then(setRecent);
  }, []);
  useEffect(refresh, [refresh, currentProjectId]);

  const open = async (projectId: string) => {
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
  if (recent.length === 0) return null;

  return (
    <section data-testid="recent-projects-panel" aria-labelledby="recent-projects-title" className="space-y-2">
      <h4 id="recent-projects-title" className="text-sm font-semibold px-1">
        最近開啟
      </h4>
      <ul className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}>
        {recent.map((r) => {
          const isCurrent = r.id === currentProjectId;
          const isMissing = missing.has(r.id);
          return (
            <li key={r.id} className="flex items-center gap-2" data-testid={`recent-item-${r.id}`}>
              <button
                type="button"
                onClick={() => void open(r.id)}
                disabled={isCurrent}
                className={`flex-1 min-w-0 text-left px-4 py-2.5 ${isCurrent ? 'cursor-default' : isDark ? 'hover:bg-slate-800/50 cursor-pointer' : 'hover:bg-slate-50 cursor-pointer'}`}
                data-testid={`recent-open-${r.id}`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm truncate">{r.name}</span>
                  {isCurrent && (
                    <span className="text-[11px] bg-indigo-600 text-white font-semibold px-2 py-0.5 rounded-full">目前開啟</span>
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

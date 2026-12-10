/**
 * "最近開啟" in the Workspace window (#138): the 10 most recently opened projects, shown as Workspace
 * rows (#174). A local-file entry reopens its file (asking for permission when needed); a moved or
 * deleted file is flagged. The row menu (#175) removes a file project from the list (the file stays
 * on disk) or deletes a draft.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { db } from '../../db/index.ts';
import { listRecentProjects, removeRecentProject } from '../../workspace/recentProjects.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { getHomeFolder } from '../../workspace/homeFolder.ts';
import { confirmLeavingCurrentProject } from '../../workspace/leaveDraft.ts';
import { openProjectInNewTab } from '../../workspace/workspaceNavigation.ts';
import { recentRow, savedPathOf, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { ProjectRow } from './ProjectRow.tsx';
import { useWorkspaceRefresh } from './WorkspaceSelection.tsx';
import { confirmAndDeleteDraft, rowMenuItems, saveRowDetails } from './rowActions.ts';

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
  const { version, refreshAll } = useWorkspaceRefresh();

  const refresh = useCallback(() => {
    void (async () => {
      // Without the File System Access API local files can't be reopened: list drafts only (#133).
      const canOpenFiles = typeof (window as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function';
      const list = (await listRecentProjects(db)).filter((r) => canOpenFiles || r.locationKind !== 'file');
      setRows(list.map((r) => recentRow(r, currentProjectId)));
    })();
  }, [currentProjectId]);
  useEffect(refresh, [refresh, version]);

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

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <section data-testid="recent-projects-panel" aria-labelledby="recent-projects-title" className="space-y-2">
      <h4 id="recent-projects-title" className="text-lg font-semibold px-1">
        Recent
      </h4>
      {rows.length === 0 && (
        <p className={`text-sm px-1 py-2 ${muted}`} data-testid="recent-empty">
          No recent projects yet. Projects you open or create appear here.
        </p>
      )}
      <ul
        role="listbox"
        aria-labelledby="recent-projects-title"
        className={`divide-y rounded-2xl border overflow-hidden ${rows.length === 0 ? 'hidden' : ''} ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}
      >
        {rows.map((row) => {
          const projectId = row.projectId!;
          const testId = `recent-item-${projectId}`;
          const isDraft = row.location === 'draft';
          const ensureProjectId = async () => projectId;
          const saveDetails = async (details: { name?: string; description?: string }) => {
            const saved = await saveRowDetails(ensureProjectId, details);
            refreshAll();
            return saved;
          };
          return (
            <ProjectRow
              key={row.key}
              row={row}
              isDark={isDark}
              testId={testId}
              onOpen={(newTab) => void open(projectId, newTab)}
              resolvePath={row.location === 'file' ? resolvePathOf(projectId) : undefined}
              warning={missing.has(projectId) ? 'File not found (moved or deleted?)' : undefined}
              menuItems={rowMenuItems({
                row,
                testId,
                open: (newTab) => void open(projectId, newTab),
                ensureProjectId,
                refreshAll,
                remove: isDraft
                  ? { label: 'Delete', run: () => confirmAndDeleteDraft(projectId, row.name, currentProjectId) }
                  : { label: 'Remove from Recent', run: () => removeRecentProject(db, projectId) },
              })}
              onSaveName={isDraft ? (name) => saveDetails({ name }) : undefined}
              onSaveDescription={(description) => saveDetails({ description })}
            />
          );
        })}
      </ul>
    </section>
  );
};

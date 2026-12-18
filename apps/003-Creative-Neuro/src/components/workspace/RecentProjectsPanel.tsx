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
import { ProjectRowList } from './ProjectRowList.tsx';
import { useWorkspaceRefresh } from './WorkspaceSelection.tsx';
import { deleteDraftItem, detailsSaver, rowMenuItems } from './rowActions.ts';
import { useMessages } from '../../i18n/index.ts';

interface RecentProjectsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  onOpened: () => void;
}

const resolvePathOf = (projectId: string) => async () =>
  savedPathOf(db, projectId, await (await getHomeFolder()).getHandleForPicker());

export const RecentProjectsPanel: React.FC<RecentProjectsPanelProps> = ({ isDark, currentProjectId, onOpened }) => {
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const m = useMessages();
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
        {m.workspace.recent}
      </h4>
      {rows.length === 0 && (
        <p className={`text-sm px-1 py-2 ${muted}`} data-testid="recent-empty">
          {m.workspace.recentEmpty}
        </p>
      )}
      {rows.length > 0 && (
        <ProjectRowList isDark={isDark} labelledBy="recent-projects-title">
          {rows.map((row) => {
            const projectId = row.projectId!;
            const testId = `recent-item-${projectId}`;
            const isDraft = row.location !== 'file'; // a draft or a cloud project: deleted here, not just removed from Recent
            const ensureProjectId = async () => projectId;
            const saveDetails = detailsSaver(ensureProjectId, refreshAll);
            return (
              <ProjectRow
                key={row.key}
                row={row}
                isDark={isDark}
                testId={testId}
                onOpen={(newTab) => void open(projectId, newTab)}
                resolvePath={row.location === 'file' ? resolvePathOf(projectId) : undefined}
                warning={missing.has(projectId) ? m.workspace.fileNotFound : undefined}
                menuItems={rowMenuItems({
                  row,
                  testId,
                  open: (newTab) => void open(projectId, newTab),
                  ensureProjectId,
                  refreshAll,
                  remove: isDraft
                    ? deleteDraftItem(projectId, row.name, currentProjectId, row.location)
                    : { label: m.workspace.menuRemoveFromRecent, run: () => removeRecentProject(db, projectId) },
                })}
                onSaveName={isDraft ? (name) => saveDetails({ name }) : undefined}
                onSaveDescription={(description) => saveDetails({ description })}
              />
            );
          })}
        </ProjectRowList>
      )}
    </section>
  );
};

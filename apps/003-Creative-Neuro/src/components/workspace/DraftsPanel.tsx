/**
 * Draft area inside the Workspace window (#139): drafts with their deletion countdown, shown as
 * Workspace rows (#174) whose menu saves them as a file, duplicates or deletes them (#175).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { db } from '../../db/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { listDrafts } from '../../workspace/drafts.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { draftRow, openedAtOf, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { ProjectRow } from './ProjectRow.tsx';
import { useWorkspaceRefresh } from './WorkspaceSelection.tsx';
import { confirmAndDeleteDraft, rowMenuItems, saveRowDetails } from './rowActions.ts';

interface DraftsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  /** `newTab`: ⌘/Ctrl + click (#141). */
  onOpen: (projectId: string, newTab: boolean) => void;
}

export const DraftsPanel: React.FC<DraftsPanelProps> = ({ isDark, currentProjectId, onOpen }) => {
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const { version, refreshAll } = useWorkspaceRefresh();

  const refresh = useCallback(() => {
    void (async () => {
      const tabs = await getProjectTabs();
      const isOpen = async (projectId: string) =>
        projectId === useProjectStore.getState().project.id || (await tabs.isOpenElsewhere(projectId));
      const drafts = await listDrafts(db, { isOpen });
      setRows(await Promise.all(drafts.map(async (d) => draftRow(d, currentProjectId, await openedAtOf(db, d.id)))));
    })();
  }, [currentProjectId]);
  useEffect(refresh, [refresh, version]);

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <section data-testid="drafts-panel" aria-labelledby="drafts-panel-title" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h4 id="drafts-panel-title" className="text-lg font-semibold">
          Drafts
        </h4>
        <span className={`text-sm ${muted}`}>Projects not saved as a file yet; deleted 7 days after they are closed</span>
      </div>

      {rows.length === 0 ? (
        <p className={`text-sm px-1 py-3 ${muted}`} data-testid="drafts-empty">
          No drafts. Every project is saved as a file.
        </p>
      ) : (
        <ul
          role="listbox"
          aria-labelledby="drafts-panel-title"
          className={`divide-y rounded-2xl border overflow-hidden ${isDark ? 'divide-slate-800/60 border-slate-800/80' : 'divide-slate-200 border-slate-200'}`}
        >
          {rows.map((row) => {
            const projectId = row.projectId!;
            const testId = `draft-item-${projectId}`;
            const ensureProjectId = async () => projectId;
            const open = (newTab: boolean) => onOpen(projectId, newTab);
            return (
              <ProjectRow
                key={row.key}
                row={row}
                isDark={isDark}
                testId={testId}
                onOpen={open}
                menuItems={rowMenuItems({
                  row,
                  testId,
                  open,
                  ensureProjectId,
                  refreshAll,
                  remove: { label: 'Delete', run: () => confirmAndDeleteDraft(projectId, row.name, currentProjectId) },
                })}
                onSaveName={async (name) => {
                  const saved = await saveRowDetails(ensureProjectId, { name });
                  refreshAll();
                  return saved;
                }}
                onSaveDescription={async (description) => {
                  const saved = await saveRowDetails(ensureProjectId, { description });
                  refreshAll();
                  return saved;
                }}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
};

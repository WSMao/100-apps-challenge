/**
 * "雲端" in the Workspace window (#320): the signed-in user's cloud projects as Workspace rows. A
 * project of another account is never listed (the cloud database only returns the owner's rows).
 */

import React, { useCallback, useEffect, useState } from 'react';
import { db, repositoryFor } from '../../db/index.ts';
import { cloudRow, openedAtOf, type WorkspaceRow } from '../../workspace/workspaceRows.ts';
import { ProjectRow } from './ProjectRow.tsx';
import { ProjectRowList } from './ProjectRowList.tsx';
import { useWorkspaceRefresh } from './WorkspaceSelection.tsx';
import { deleteDraftItem, detailsSaver, rowMenuItems } from './rowActions.ts';
import { useMessages, messages } from '../../i18n/index.ts';
import { exportAllCloudProjects } from '../../workspace/cloudExport.ts';
import { notify } from '../../workspace/notify.ts';

interface CloudProjectsPanelProps {
  isDark: boolean;
  currentProjectId: string;
  /** `newTab`: ⌘/Ctrl + click (#141). */
  onOpen: (projectId: string, newTab: boolean) => void;
}

export const CloudProjectsPanel: React.FC<CloudProjectsPanelProps> = ({ isDark, currentProjectId, onOpen }) => {
  const [rows, setRows] = useState<WorkspaceRow[]>([]);
  const m = useMessages();
  const { version, refreshAll } = useWorkspaceRefresh();

  const refresh = useCallback(() => {
    void (async () => {
      const cloud = (await repositoryFor(db).list()).filter((s) => s.locationKind === 'cloud');
      cloud.sort((a, b) => b.updatedAt - a.updatedAt);
      setRows(await Promise.all(cloud.map(async (s) => cloudRow(s, currentProjectId, await openedAtOf(db, s.id)))));
    })();
  }, [currentProjectId]);
  useEffect(refresh, [refresh, version]);

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <section data-testid="cloud-panel" aria-labelledby="cloud-panel-title" className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h4 id="cloud-panel-title" className="text-lg font-semibold">
          {m.workspace.cloud}
        </h4>
        <span className={`text-sm ${muted}`}>{m.workspace.cloudHint}</span>
        <button
          type="button"
          data-testid="cloud-export-all"
          onClick={() =>
            void exportAllCloudProjects()
              .then((count) => notify(count === 0 ? messages().workspace.exportAllNone : messages().workspace.exportAllDone(count)))
              .catch(() => notify(messages().workspace.exportFailed))
          }
          className="text-sm text-indigo-500 hover:underline cursor-pointer"
        >
          {m.workspace.exportAll}
        </button>
      </div>

      {rows.length === 0 ? (
        <p className={`text-sm px-1 py-3 ${muted}`} data-testid="cloud-empty">
          {m.workspace.cloudEmpty}
        </p>
      ) : (
        <ProjectRowList isDark={isDark} labelledBy="cloud-panel-title">
          {rows.map((row) => {
            const projectId = row.projectId!;
            const testId = `cloud-item-${projectId}`;
            const ensureProjectId = async () => projectId;
            const open = (newTab: boolean) => onOpen(projectId, newTab);
            const saveDetails = detailsSaver(ensureProjectId, refreshAll);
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
                  remove: deleteDraftItem(projectId, row.name, currentProjectId, 'cloud'),
                })}
                onSaveName={(name) => saveDetails({ name })}
                onSaveDescription={(description) => saveDetails({ description })}
              />
            );
          })}
        </ProjectRowList>
      )}
    </section>
  );
};

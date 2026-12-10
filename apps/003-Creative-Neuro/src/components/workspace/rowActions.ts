/**
 * What a Workspace row's menu offers (#175), shared by Home, 最近開啟 and 草稿:
 * Open / Open in new tab / Copy link / Save as / Duplicate / Delete (when the zone allows it).
 */

import { db } from '../../db/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { duplicateProject } from '../../workspace/duplicateProject.ts';
import { notify } from '../../workspace/notify.ts';
import { projectTabUrl } from '../../workspace/workspaceNavigation.ts';
import type { WorkspaceRow } from '../../workspace/workspaceRows.ts';
import type { RowMenuItem } from './RowMenu.tsx';

export interface RowActionContext {
  row: WorkspaceRow;
  /** Prefix of the menu items' test ids. */
  testId: string;
  open: (newTab: boolean) => void;
  /** The row's project id; a Home file is read into the browser first. Null when unreadable. */
  ensureProjectId: () => Promise<string | null>;
  /** Re-reads every zone (a copy appears among the drafts, a saved draft leaves them, …). */
  refreshAll: () => void;
  /** The zone's Delete, when it has one. */
  remove?: { label: string; run: () => Promise<void> };
}

/** Deleting a draft (#139, #172, #175): always confirmed; the draft open here can be deleted too. */
export async function confirmAndDeleteDraft(projectId: string, name: string, openHereId: string): Promise<void> {
  const tabs = await getProjectTabs();
  const question =
    projectId === openHereId
      ? `Delete the open draft "${name}"? This cannot be undone.`
      : (await tabs.isOpenElsewhere(projectId))
      ? `"${name}" is open in another tab. Delete this draft? This cannot be undone.`
      : `Delete the draft "${name}"? This cannot be undone.`;
  if (window.confirm(question)) await tabs.deleteProject(projectId);
}

export function rowMenuItems({ row, testId, open, ensureProjectId, refreshAll, remove }: RowActionContext): RowMenuItem[] {
  const withProject = (action: (projectId: string) => Promise<void>) => () =>
    void ensureProjectId().then((projectId) => (projectId ? action(projectId) : notify(`Cannot read "${row.name}"`)));

  const items: RowMenuItem[] = [
    { label: 'Open', onSelect: () => open(false), testId: `${testId}-menu-open` },
    { label: 'Open in new tab', onSelect: () => open(true), testId: `${testId}-menu-open-new-tab` },
    {
      label: 'Copy link',
      testId: `${testId}-menu-copy-link`,
      onSelect: withProject(async (projectId) => {
        await navigator.clipboard.writeText(projectTabUrl(new URL(window.location.href), projectId));
        notify('Link copied');
      }),
    },
    {
      label: 'Save as',
      testId: `${testId}-menu-save-as`,
      onSelect: withProject(async (projectId) => {
        await (await getProjectFiles()).saveAs(projectId);
        refreshAll();
      }),
    },
    {
      label: 'Duplicate',
      testId: `${testId}-menu-duplicate`,
      onSelect: withProject(async (projectId) => {
        if (await duplicateProject(db, projectId, useProjectStore)) notify(`Created "${row.name} copy" (draft)`);
        refreshAll();
      }),
    },
  ];
  if (remove) {
    items.push({
      label: remove.label,
      danger: true,
      testId: `${testId}-menu-delete`,
      onSelect: () => void remove.run().then(refreshAll),
    });
  }
  return items;
}

/** Saves an edited description or draft name (#175); a file project is written back to its file. */
export async function saveRowDetails(
  ensureProjectId: () => Promise<string | null>,
  details: { name?: string; description?: string }
): Promise<boolean> {
  const projectId = await ensureProjectId();
  return projectId ? (await getProjectFiles()).updateDetails(projectId, details) : false;
}

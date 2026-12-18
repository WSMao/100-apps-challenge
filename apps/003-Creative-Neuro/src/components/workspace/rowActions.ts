/**
 * What a Workspace row's menu offers (#175), shared by Home, 最近開啟 and 草稿:
 * Open / Open in new tab / Copy link / Save as / Duplicate / Delete (when the zone allows it).
 */

import { db } from '../../db/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { getProjectFiles } from '../../workspace/projectFiles.ts';
import { getProjectTabs } from '../../workspace/projectTabs.ts';
import { duplicateProject } from '../../workspace/duplicateProject.ts';
import { uploadAndNotify } from '../../workspace/uploadToCloud.ts';
import { getCloudSync } from '../../cloud/cloudSync.ts';
import { notify } from '../../workspace/notify.ts';
import { shareableLink } from '../../workspace/cloudLinks.ts';
import { exportCloudProject } from '../../workspace/cloudExport.ts';
import type { WorkspaceRow } from '../../workspace/workspaceRows.ts';
import type { RowMenuItem } from './RowMenu.tsx';
import type { ProjectDetails } from '../../types/projectRecord.ts';
import { messages } from '../../i18n/index.ts';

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
export async function confirmAndDeleteDraft(
  projectId: string,
  name: string,
  openHereId: string,
  location: WorkspaceRow['location'] = 'draft'
): Promise<void> {
  const tabs = await getProjectTabs();
  const question =
    location === 'cloud'
      ? messages().workspace.confirmDeleteCloud(name)
      : projectId === openHereId
      ? messages().workspace.confirmDeleteOpen(name)
      : (await tabs.isOpenElsewhere(projectId))
      ? messages().workspace.confirmDeleteElsewhere(name)
      : messages().workspace.confirmDelete(name);
  if (window.confirm(question)) await tabs.deleteProject(projectId);
}

export function rowMenuItems({ row, testId, open, ensureProjectId, refreshAll, remove }: RowActionContext): RowMenuItem[] {
  const m = messages();
  const withProject = (action: (projectId: string) => Promise<void>) => () =>
    void ensureProjectId().then((projectId) => (projectId ? action(projectId) : notify(messages().workspace.cannotRead(row.name))));

  const items: RowMenuItem[] = [
    { label: m.workspace.menuOpen, onSelect: () => open(false), testId: `${testId}-menu-open` },
    { label: m.workspace.menuOpenNewTab, onSelect: () => open(true), testId: `${testId}-menu-open-new-tab` },
    {
      label: m.workspace.menuCopyLink,
      testId: `${testId}-menu-copy-link`,
      onSelect: withProject(async (projectId) => {
        await navigator.clipboard.writeText(shareableLink(new URL(window.location.href), projectId));
        notify(messages().workspace.linkCopied);
      }),
    },
    {
      label: m.workspace.menuDownload,
      testId: `${testId}-menu-download`,
      onSelect: withProject(async (projectId) => {
        try {
          if (!(await exportCloudProject(projectId))) notify(messages().workspace.cannotRead(row.name));
        } catch {
          notify(messages().workspace.exportFailed);
        }
      }),
    },
    {
      label: m.workspace.menuSaveAs,
      testId: `${testId}-menu-save-as`,
      onSelect: withProject(async (projectId) => {
        await (await getProjectFiles()).saveAs(projectId);
        refreshAll();
      }),
    },
    {
      label: m.workspace.menuDuplicate,
      testId: `${testId}-menu-duplicate`,
      onSelect: withProject(async (projectId) => {
        if (await duplicateProject(db, projectId, useProjectStore)) notify(messages().workspace.duplicated(row.name));
        refreshAll();
      }),
    },
    {
      label: m.workspace.menuUploadToCloud,
      testId: `${testId}-menu-upload`,
      onSelect: withProject(async (projectId) => {
        await uploadAndNotify({ database: db, projectId, store: useProjectStore, name: row.name });
        refreshAll();
      }),
    },
  ].filter(
    // Upload to cloud is for Draft and File projects, and only where there is a cloud (#324).
    (item) => !item.testId.endsWith('-menu-upload') || (row.location !== 'cloud' && getCloudSync() !== null)
  ).filter(
    // Save as of a cloud project stays hidden: it would turn the project into a file project while its images stay in the cloud. Only a cloud project has a link to share (#322); a local one opens in this browser only.
    (item) =>
      item.testId.endsWith('-menu-copy-link') || item.testId.endsWith('-menu-download')
        ? row.location === 'cloud'
        : row.location !== 'cloud' || !item.testId.endsWith('-menu-save-as')
  );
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

/**
 * Saving an edited description or draft name (#175), then re-reading every zone; a file project is
 * written back to its file. Resolves to whether it was saved.
 */
export const detailsSaver =
  (ensureProjectId: () => Promise<string | null>, refreshAll: () => void) =>
  async (details: ProjectDetails): Promise<boolean> => {
    const projectId = await ensureProjectId();
    const saved = projectId ? await (await getProjectFiles()).updateDetails(projectId, details) : false;
    refreshAll();
    return saved;
  };

/** The Delete item of a draft row, wherever the draft is listed. */
export const deleteDraftItem = (
  projectId: string,
  name: string,
  openHereId: string,
  location: WorkspaceRow['location'] = 'draft'
): NonNullable<RowActionContext['remove']> => ({
  label: messages().workspace.menuDelete,
  run: () => confirmAndDeleteDraft(projectId, name, openHereId, location),
});

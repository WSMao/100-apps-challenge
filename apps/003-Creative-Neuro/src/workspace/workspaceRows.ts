/**
 * The rows of the Workspace window (#174). Home files, 最近開啟 and 草稿 all show as the same row:
 * name, description, modified / opened dates, where it is saved, a blue dot for the project open in
 * this tab, and (drafts) the deletion countdown. Everything here reads summaries and settings only,
 * never project content, except to match a Home file to a known project or resolve a saved path.
 */

import { repositoryFor, type CreativeNeuroDB } from '../db/index.ts';
import type { ProjectLocation, ProjectSummary } from '../types/index.ts';
import type { DraftSummary } from './drafts.ts';
import { lastSeenOpenAt } from './drafts.ts';
import { openedAtInRecent, type RecentProject } from './recentProjects.ts';
import type { DirectoryHandleLike, HomeFile } from './homeFolder.ts';
import { projectNameFromFileName, type FileHandleLike } from './projectFiles.ts';
import { messages } from '../i18n/index.ts';

export type WorkspaceZone = 'home' | 'recent' | 'cloud' | 'drafts';

export interface WorkspaceRow {
  /** Unique within the window: the same project may appear in several zones. */
  key: string;
  zone: WorkspaceZone;
  /** Null for a Home file never opened in this browser. */
  projectId: string | null;
  name: string;
  description: string;
  modifiedAt: number;
  openedAt: number | null;
  location: ProjectLocation['kind'];
  fileName?: string;
  /** Known without reading the project (Home files); otherwise resolved when expanded. */
  path?: string;
  /** Drafts no tab has open. */
  daysLeft?: number;
  isOpenHere: boolean;
}

/** Where a draft is saved, in the current language. */
export const draftPathLabel = (): string => messages().workspace.draftPath;

/** ↑ (-1) / ↓ (+1) over the rows in window order; stops at both ends. */
export function moveSelection(keys: string[], current: string | null, delta: 1 | -1): string | null {
  if (keys.length === 0) return null;
  const index = current ? keys.indexOf(current) : -1;
  if (index === -1) return delta > 0 ? keys[0] : keys[keys.length - 1];
  return keys[Math.min(keys.length - 1, Math.max(0, index + delta))];
}

const summaryRow = (
  zone: WorkspaceZone,
  summary: ProjectSummary,
  openHereId: string,
  openedAt: number | null
): WorkspaceRow => ({
  key: `${zone}:${summary.id}`,
  zone,
  projectId: summary.id,
  name: summary.name,
  description: summary.description ?? '',
  modifiedAt: summary.updatedAt,
  openedAt,
  location: summary.locationKind === 'file' || summary.locationKind === 'cloud' ? summary.locationKind : 'draft',
  ...(summary.fileName ? { fileName: summary.fileName } : {}),
  ...(summary.locationKind === 'file'
    ? {}
    : { path: summary.locationKind === 'cloud' ? messages().workspace.cloudPath : draftPathLabel() }),
  isOpenHere: summary.id === openHereId,
});

/**
 * When the project was last opened: the time 最近開啟 recorded, else the last time a tab had it open
 * (kept for every project, refreshed while open). Every zone shows the same date for a project.
 */
export async function openedAtOf(database: CreativeNeuroDB, projectId: string): Promise<number | null> {
  return (await openedAtInRecent(database, projectId)) ?? (await lastSeenOpenAt(database, projectId));
}

export function draftRow(draft: DraftSummary, openHereId: string, openedAt: number | null): WorkspaceRow {
  return {
    ...summaryRow('drafts', draft, openHereId, openedAt),
    daysLeft: draft.open ? undefined : draft.daysLeft,
  };
}

export function cloudRow(summary: ProjectSummary, openHereId: string, openedAt: number | null): WorkspaceRow {
  return summaryRow('cloud', summary, openHereId, openedAt);
}

export function recentRow(recent: RecentProject, openHereId: string): WorkspaceRow {
  return summaryRow('recent', recent, openHereId, recent.openedAt);
}

/**
 * Home files, each matched to the project stored for that very file (same name and the same file
 * on disk), so a file opened before shows its description and open time.
 */
export async function homeRows(
  database: CreativeNeuroDB,
  folderName: string,
  files: HomeFile[],
  openHereId: string
): Promise<WorkspaceRow[]> {
  const repo = repositoryFor(database);
  const fileSummaries = (await repo.list()).filter((s) => s.locationKind === 'file');

  const matchOf = async (file: HomeFile): Promise<ProjectSummary | null> => {
    for (const candidate of fileSummaries.filter((s) => s.fileName === file.name)) {
      const location = (await repo.load(candidate.id))?.location;
      const handle = location?.kind === 'file' ? location.handle : undefined;
      if (handle && (await file.handle.isSameEntry?.(handle as FileHandleLike))) return candidate;
    }
    return null;
  };

  return Promise.all(
    files.map(async (file): Promise<WorkspaceRow> => {
      const match = await matchOf(file);
      return {
        key: `home:${file.name}`,
        zone: 'home',
        projectId: match?.id ?? null,
        name: projectNameFromFileName(file.name),
        description: match?.description ?? '',
        modifiedAt: file.lastModified,
        openedAt: match ? await openedAtOf(database, match.id) : null,
        location: 'file',
        fileName: file.name,
        path: `${folderName}/${file.name}`,
        isOpenHere: Boolean(match && match.id === openHereId),
      };
    })
  );
}

/**
 * Where a project is saved, as far as the browser lets us know: a file inside Home shows its path
 * from the Home folder; any other file only its name (File System Access hides full paths).
 */
export async function savedPathOf(
  database: CreativeNeuroDB,
  projectId: string,
  home: DirectoryHandleLike | undefined
): Promise<string> {
  const location = (await repositoryFor(database).load(projectId))?.location;
  if (location?.kind === 'cloud') return messages().workspace.cloudPath;
  if (!location || location.kind !== 'file') return draftPathLabel();
  const segments = location.handle && home?.resolve ? await home.resolve(location.handle) : null;
  return segments ? [home!.name, ...segments].join('/') : location.fileName;
}

/** "12/10/26, 2:05 PM"; "—" when unknown (e.g. a Home file never opened in this browser). */
export function formatRowDate(time: number | null): string {
  if (!time) return '—';
  return new Date(time).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
}

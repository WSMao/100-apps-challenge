/**
 * The 10 most recently opened projects (#138), shared by every tab through IndexedDB `settings`.
 * Only ids and open times are stored; names and locations come from the project summaries, so the
 * list never reads project content (#129) and a deleted project simply drops out.
 */

import type { ProjectSummary } from '../types/index.ts';
import { repositoryFor, type CreativeNeuroDB } from '../db/index.ts';
import type { ProjectTabs } from './projectTabs.ts';

export const RECENT_PROJECT_LIMIT = 10;
const RECENT_KEY = 'recentProjects';

type RecentEntry = { projectId: string; openedAt: number };
export interface RecentProject extends ProjectSummary {
  openedAt: number;
}

async function readEntries(database: CreativeNeuroDB): Promise<RecentEntry[]> {
  const stored = (await database.settings.get(RECENT_KEY))?.value;
  return Array.isArray(stored) ? (stored as RecentEntry[]) : [];
}

async function writeEntries(database: CreativeNeuroDB, entries: RecentEntry[]): Promise<void> {
  await database.settings.put({ key: RECENT_KEY, value: entries.slice(0, RECENT_PROJECT_LIMIT) });
}

/** Read-modify-write in one transaction, so two tabs recording at once don't lose an entry (#168). */
function updateEntries(database: CreativeNeuroDB, change: (entries: RecentEntry[]) => RecentEntry[]) {
  return database.transaction('rw', database.settings, async () => {
    await writeEntries(database, change(await readEntries(database)));
  });
}

export async function recordRecentProject(
  database: CreativeNeuroDB,
  projectId: string,
  openedAt: number = Date.now()
): Promise<void> {
  await updateEntries(database, (entries) => [
    { projectId, openedAt },
    ...entries.filter((entry) => entry.projectId !== projectId),
  ]);
}

/** When this project was opened, as recorded by Recent; null when it is not among the recent 10. */
export async function openedAtInRecent(database: CreativeNeuroDB, projectId: string): Promise<number | null> {
  return (await readEntries(database)).find((entry) => entry.projectId === projectId)?.openedAt ?? null;
}

export async function removeRecentProject(database: CreativeNeuroDB, projectId: string): Promise<void> {
  await updateEntries(database, (entries) => entries.filter((entry) => entry.projectId !== projectId));
}

/** Newest first. Projects that no longer exist are dropped, freeing their place among the 10. */
export async function listRecentProjects(database: CreativeNeuroDB): Promise<RecentProject[]> {
  const summaries = new Map((await repositoryFor(database).list()).map((s) => [s.id, s]));
  const entries = await readEntries(database);
  if (entries.some((entry) => !summaries.has(entry.projectId))) {
    await updateEntries(database, (current) => current.filter((entry) => summaries.has(entry.projectId)));
  }
  return entries.flatMap((entry) => {
    const summary = summaries.get(entry.projectId);
    return summary ? [{ ...summary, openedAt: entry.openedAt }] : [];
  });
}

/** Records each project this tab opens (open, create, ⌘O, import). Returns the unsubscribe. */
export function trackRecentProjects(tabs: Pick<ProjectTabs, 'getStatus' | 'subscribe'>, database: CreativeNeuroDB): () => void {
  let last: string | null = null;
  const check = () => {
    const status = tabs.getStatus();
    if (status.kind !== 'editing' || status.projectId === last) return;
    last = status.projectId;
    void recordRecentProject(database, status.projectId);
  };
  check();
  return tabs.subscribe(check);
}

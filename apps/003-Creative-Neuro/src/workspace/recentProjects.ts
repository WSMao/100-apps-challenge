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

export async function recordRecentProject(
  database: CreativeNeuroDB,
  projectId: string,
  openedAt: number = Date.now()
): Promise<void> {
  const others = (await readEntries(database)).filter((entry) => entry.projectId !== projectId);
  await writeEntries(database, [{ projectId, openedAt }, ...others]);
}

export async function removeRecentProject(database: CreativeNeuroDB, projectId: string): Promise<void> {
  await writeEntries(database, (await readEntries(database)).filter((entry) => entry.projectId !== projectId));
}

/** Newest first; projects that no longer exist are left out. */
export async function listRecentProjects(database: CreativeNeuroDB): Promise<RecentProject[]> {
  const summaries = new Map((await repositoryFor(database).list()).map((s) => [s.id, s]));
  return (await readEntries(database)).flatMap((entry) => {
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

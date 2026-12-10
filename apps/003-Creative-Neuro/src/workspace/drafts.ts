/**
 * Draft area (#139): drafts live only in IndexedDB. A draft open in any tab never counts down;
 * a closed draft is deleted 7 days after it was last used or last open, whichever is later.
 */

import type { BoundProjectStore } from '../store/projectStore.ts';
import type { ProjectSummary } from '../types/index.ts';
import { deleteProjectWithAssets, repositoryFor, type CreativeNeuroDB } from '../db/index.ts';

export const DRAFT_RETENTION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_RECORD_INTERVAL_MS = 10 * 60 * 1000;

export interface DraftSummary extends ProjectSummary {
  /** Open in some tab: no countdown, never deleted. */
  open: boolean;
  expiresAt: number;
  /** Whole days left, rounded up; 0 once expired. */
  daysLeft: number;
  /** When a tab last had it open; null when never recorded. */
  openedAt: number | null;
}

type IsOpen = (projectId: string) => Promise<boolean>;

const EXPIRY_STARTED_KEY = 'draftExpiryStartedAt';
const lastOpenKey = (projectId: string) => `draftLastOpen:${projectId}`;

/**
 * When drafts started expiring on this device. Drafts last edited before that get a full
 * retention period from this moment, so upgrading never deletes them without warning.
 */
async function expiryStartedAt(database: CreativeNeuroDB, now: number): Promise<number> {
  const stored = (await database.settings.get(EXPIRY_STARTED_KEY))?.value;
  if (typeof stored === 'number') return stored;
  await startDraftExpiry(database, now);
  return now;
}

/** Records when drafts started expiring on this device (normally set on first use). */
export async function startDraftExpiry(database: CreativeNeuroDB, startedAt: number): Promise<void> {
  await database.settings.put({ key: EXPIRY_STARTED_KEY, value: startedAt });
}

async function lastOpenAt(database: CreativeNeuroDB, projectId: string): Promise<number> {
  const stored = (await database.settings.get(lastOpenKey(projectId)))?.value;
  return typeof stored === 'number' ? stored : 0;
}

/** When a tab last had this project open (any project, not only drafts); null when never seen. */
export async function lastOpenedAt(database: CreativeNeuroDB, projectId: string): Promise<number | null> {
  return (await lastOpenAt(database, projectId)) || null;
}

/** Drafts: open ones first, then soonest to expire. */
export async function listDrafts(
  database: CreativeNeuroDB,
  { now = Date.now(), isOpen = async () => false }: { now?: number; isOpen?: IsOpen } = {}
): Promise<DraftSummary[]> {
  const startedAt = await expiryStartedAt(database, now);
  const summaries = (await repositoryFor(database).list()).filter(
    (summary) => (summary.locationKind ?? 'draft') === 'draft'
  );
  const drafts = await Promise.all(
    summaries.map(async (summary): Promise<DraftSummary> => {
      const openedAt = await lastOpenAt(database, summary.id);
      const since = Math.max(summary.updatedAt, openedAt, startedAt);
      const expiresAt = since + DRAFT_RETENTION_DAYS * DAY_MS;
      return {
        ...summary,
        open: await isOpen(summary.id),
        expiresAt,
        daysLeft: Math.max(0, Math.ceil((expiresAt - now) / DAY_MS)),
        openedAt: openedAt || null,
      };
    })
  );
  return drafts.sort((a, b) => Number(b.open) - Number(a.open) || a.expiresAt - b.expiresAt);
}

/** Deletes expired drafts (and their assets) that no tab has open. Returns the deleted ids. */
export async function purgeExpiredDrafts(
  database: CreativeNeuroDB,
  { now = Date.now(), isOpen }: { now?: number; isOpen: IsOpen }
): Promise<string[]> {
  const removed: string[] = [];
  for (const entry of await listDrafts(database, { now, isOpen })) {
    if (entry.open || entry.expiresAt > now) continue;
    await deleteProjectWithAssets(entry.id, database);
    await database.settings.delete(lastOpenKey(entry.id));
    removed.push(entry.id);
  }
  return removed;
}

export interface OpenProjectTracker {
  /** Records "open right now" for this tab's project (call on page hide). */
  recordNow(): Promise<void>;
  dispose(): void;
}

/**
 * Records when this tab's project was last open: now, every `intervalMs` while it stays open, and
 * the moment the tab moves to another project. A closed draft counts down from the last record, so
 * even when the close itself is never recorded (crash, discarded tab) it is at most one interval off.
 */
export function trackOpenProject(
  store: BoundProjectStore,
  database: CreativeNeuroDB,
  { intervalMs = OPEN_RECORD_INTERVAL_MS }: { intervalMs?: number } = {}
): OpenProjectTracker {
  const record = (projectId: string) =>
    database.settings.put({ key: lastOpenKey(projectId), value: Date.now() }).then(() => undefined);
  const recordNow = () => record(store.getState().project.id);

  void recordNow();
  const timer = setInterval(() => void recordNow(), intervalMs);
  const unsubscribe = store.subscribe((current, previous) => {
    if (current.project.id === previous.project.id) return;
    void record(previous.project.id);
    void record(current.project.id);
  });

  return {
    recordNow,
    dispose() {
      clearInterval(timer);
      unsubscribe();
    },
  };
}

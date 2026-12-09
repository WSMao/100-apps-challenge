/**
 * Draft area (#139): drafts live only in IndexedDB and expire 7 days after their last edit.
 */

import type { ProjectSummary } from '../types/index.ts';
import { deleteProjectWithAssets, repositoryFor, type CreativeNeuroDB } from '../db/index.ts';

export const DRAFT_RETENTION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DraftSummary extends ProjectSummary {
  expiresAt: number;
  /** Whole days left, rounded up; 0 once expired. */
  daysLeft: number;
}

const EXPIRY_STARTED_KEY = 'draftExpiryStartedAt';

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

const toDraft = (summary: ProjectSummary, now: number, startedAt: number): DraftSummary => {
  const expiresAt = Math.max(summary.updatedAt, startedAt) + DRAFT_RETENTION_DAYS * DAY_MS;
  return { ...summary, expiresAt, daysLeft: Math.max(0, Math.ceil((expiresAt - now) / DAY_MS)) };
};

/** Drafts, soonest to expire first. */
export async function listDrafts(database: CreativeNeuroDB, now: number = Date.now()): Promise<DraftSummary[]> {
  const startedAt = await expiryStartedAt(database, now);
  return (await repositoryFor(database).list())
    .filter((summary) => (summary.locationKind ?? 'draft') === 'draft')
    .map((summary) => toDraft(summary, now, startedAt))
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

/** Deletes expired drafts (and their assets) that no tab has open. Returns the deleted ids. */
export async function purgeExpiredDrafts(
  database: CreativeNeuroDB,
  { now = Date.now(), isOpen }: { now?: number; isOpen: (projectId: string) => Promise<boolean> }
): Promise<string[]> {
  const removed: string[] = [];
  for (const entry of await listDrafts(database, now)) {
    if (entry.expiresAt > now || (await isOpen(entry.id))) continue;
    await deleteProjectWithAssets(entry.id, database);
    removed.push(entry.id);
  }
  return removed;
}

/**
 * Undo for the MCP server (#336): saving a changed project while keeping its previous version, and restoring it.
 */
import { isRepairableProjectRecord, normalizeProjectRecord, type ProjectRecord } from '../src/types/projectRecord.ts';
import type { UndoSnapshots } from './mcpUndoSnapshots';
import type { VersionedProjectRepository } from './rowsProjectRepository';

export interface KeepRequest {
  repository: VersionedProjectRepository;
  snapshots?: UndoSnapshots;
  /** The project as loaded, at `baseVersion`. */
  before: ProjectRecord;
  after: ProjectRecord;
  baseVersion: number;
}

export type KeepOutcome = { saved: false } | { saved: true; undoKept: boolean };

/**
 * Saves `after` only if the cloud is still at `baseVersion`, then keeps `before` so the change can be undone. The change is
 * already saved when the version is kept, so a failure to keep it does not undo the save: it is reported as `undoKept: false`.
 */
export async function saveKeepingUndo({ repository, snapshots, before, after, baseVersion }: KeepRequest): Promise<KeepOutcome> {
  const version = await repository.saveVersioned(after, baseVersion);
  if (version === null) return { saved: false };
  if (!snapshots) return { saved: true, undoKept: false };
  try {
    await snapshots.add(before.id, before, version);
    return { saved: true, undoKept: true };
  } catch {
    return { saved: true, undoKept: false };
  }
}

export type UndoOutcome =
  | { kind: 'project-not-found' }
  | { kind: 'nothing' }
  | { kind: 'changed' }
  | { kind: 'invalid' }
  | { kind: 'undone'; remaining: boolean };

export async function undoLastBatch(
  { repository, snapshots, projectId }: { repository: VersionedProjectRepository; snapshots: UndoSnapshots; projectId: string },
  now: () => number = Date.now,
): Promise<UndoOutcome> {
  const current = await repository.loadVersioned(projectId);
  if (!current) return { kind: 'project-not-found' };
  const snapshot = await snapshots.latest(projectId);
  if (!snapshot) return { kind: 'nothing' };
  if (snapshot.versionAfter !== current.version) {
    // Putting an older version back now would overwrite what changed since; and every older one is behind that change too.
    await snapshots.clear(projectId);
    return { kind: 'changed' };
  }
  // The kept record came back from a store the user's own token can reach: only a well-formed project is put back, and always
  // as THIS project (never under the id or owner the record claims).
  if (!isRepairableProjectRecord(snapshot.record)) {
    await snapshots.clear(projectId);
    return { kind: 'invalid' };
  }
  const restored: ProjectRecord = { ...normalizeProjectRecord(snapshot.record), id: projectId, location: { kind: 'cloud' }, updatedAt: now() };
  const version = await repository.saveVersioned(restored, current.version);
  if (version === null) {
    await snapshots.clear(projectId);
    return { kind: 'changed' };
  }
  await snapshots.remove(snapshot.id);
  // The next older version was kept for the cloud version before this undo; it is now the one this undo wrote.
  const next = await snapshots.latest(projectId);
  if (next) await snapshots.setVersionAfter(next.id, version);
  return { kind: 'undone', remaining: next !== null };
}

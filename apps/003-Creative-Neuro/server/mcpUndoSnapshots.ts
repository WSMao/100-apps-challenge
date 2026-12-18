/**
 * The versions the MCP server keeps so an external AI's batches can be undone (#336). Before each MCP batch that changes a
 * project, the project as it was is stored here together with the cloud version the batch's save produced (`versionAfter`).
 * Undo restores the newest one only while the cloud is still at that version: if the user edited in Neuro since, the version
 * differs and undo refuses (decision 5 of #250).
 *
 * The Supabase side works as the USER (publishable key + the user's token): no secret key. The table `mcp_undo_snapshots` is
 * closed to that token; everything goes through SECURITY DEFINER functions (see `createSupabaseUndoSnapshots`).
 * Behind a seam so tests use `createMemoryUndoSnapshots`.
 */
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { callRpc, type SupabaseRpcClient } from './supabaseRpc';

/** How many versions are kept per project; the oldest are dropped. The one place this is set. */
export const MCP_UNDO_LIMIT = 20;

export interface UndoSnapshot {
  id: string;
  projectId: string;
  /** The project before the batch. */
  record: ProjectRecord;
  /** The cloud version right after the batch was saved. */
  versionAfter: number;
}

/** One user's kept versions. */
export interface UndoSnapshots {
  /** Keeps `record` (the project before a batch); drops the oldest ones of that project beyond the limit. */
  add(projectId: string, record: ProjectRecord, versionAfter: number): Promise<void>;
  /** The newest kept version of the project; null when none. */
  latest(projectId: string): Promise<UndoSnapshot | null>;
  /** After an undo the newest version below now matches the cloud version that the undo produced. */
  setVersionAfter(id: string, versionAfter: number): Promise<void>;
  remove(id: string): Promise<void>;
  /** Forgets every kept version of the project. */
  clear(projectId: string): Promise<void>;
}

export interface MemoryUndoSnapshots {
  forUser(userId: string): UndoSnapshots;
}

/** For tests and dev: every user's versions in memory, each user seeing only their own. */
export function createMemoryUndoSnapshots({ limit = MCP_UNDO_LIMIT }: { limit?: number } = {}): MemoryUndoSnapshots {
  const all: Array<UndoSnapshot & { userId: string }> = [];
  let nextId = 1;
  return {
    forUser(userId) {
      const mine = (projectId: string) => all.filter((s) => s.userId === userId && s.projectId === projectId);
      const drop = (ids: Set<string>) => all.splice(0, all.length, ...all.filter((s) => !ids.has(s.id)));
      return {
        async add(projectId, record, versionAfter) {
          all.push({ id: String(nextId++), userId, projectId, record, versionAfter });
          drop(new Set(mine(projectId).slice(0, -limit).map((s) => s.id)));
        },
        async latest(projectId) {
          const found = mine(projectId).at(-1);
          return found ? { id: found.id, projectId, record: found.record, versionAfter: found.versionAfter } : null;
        },
        async setVersionAfter(id, versionAfter) {
          const found = all.find((s) => s.id === id && s.userId === userId);
          if (found) found.versionAfter = versionAfter;
        },
        async remove(id) {
          drop(new Set(all.filter((s) => s.id === id && s.userId === userId).map((s) => s.id)));
        },
        async clear(projectId) {
          drop(new Set(mine(projectId).map((s) => s.id)));
        },
      };
    },
  };
}

interface SnapshotRow {
  id: number | string;
  project_id: string;
  data: ProjectRecord;
  version_after: number | string;
}

const snapshotOfRow = (row: SnapshotRow): UndoSnapshot => ({ id: String(row.id), projectId: row.project_id, record: row.data, versionAfter: Number(row.version_after) });

/**
 * Through the database functions `mcp_snapshot_*` (SECURITY DEFINER, owner = auth.uid(); `add` checks the project is the
 * caller's own). The table itself is closed to the user's token, so an outside AI holding it cannot write or edit a snapshot
 * directly. It could still call `mcp_snapshot_add` itself with a record of its own choosing, which is why undo checks
 * what it reads back (`undoLastBatch`).
 */
export function createSupabaseUndoSnapshots(client: SupabaseRpcClient, { limit = MCP_UNDO_LIMIT }: { limit?: number } = {}): UndoSnapshots {
  return {
    async add(projectId, record, versionAfter) {
      await callRpc(client, 'mcp_snapshot_add', { p_project_id: projectId, p_data: record, p_version_after: versionAfter, p_keep: limit });
    },
    async latest(projectId) {
      const row = (await callRpc(client, 'mcp_snapshot_latest', { p_project_id: projectId })) as SnapshotRow | null;
      return row ? snapshotOfRow(row) : null;
    },
    async setVersionAfter(id, versionAfter) {
      await callRpc(client, 'mcp_snapshot_set_version', { p_id: id, p_version_after: versionAfter });
    },
    async remove(id) {
      await callRpc(client, 'mcp_snapshot_remove', { p_id: id });
    },
    async clear(projectId) {
      await callRpc(client, 'mcp_snapshot_clear', { p_project_id: projectId });
    },
  };
}

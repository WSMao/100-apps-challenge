/**
 * The versions the MCP server keeps so an external AI's batches can be undone (#336). Before each MCP batch that changes a
 * project, the project as it was is stored here together with the cloud version the batch's save produced (`versionAfter`).
 * Undo restores the newest one only while the cloud is still at that version: if the user edited in Neuro since, the version
 * differs and undo refuses (decision 5 of #250).
 *
 * The Supabase side works as the USER (publishable key + the user's token, Row Level Security, table `mcp_undo_snapshots`):
 * no secret key. Because it is the user's own token, the user could edit or delete their own snapshot rows; that only
 * affects their own data (a deleted row means "nothing to undo", an edited one restores what they wrote into their own project).
 * Behind a seam so tests use `createMemoryUndoSnapshots`.
 */
import type { ProjectRecord } from '../src/types/projectRecord.ts';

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

interface QueryResult {
  data?: unknown;
  error: { message: string } | null;
}

/** The part of the Supabase query builder used here (awaiting it runs the query). */
interface SnapshotQuery extends PromiseLike<QueryResult> {
  select(columns: string): SnapshotQuery;
  insert(values: Record<string, unknown>): SnapshotQuery;
  update(values: Record<string, unknown>): SnapshotQuery;
  delete(): SnapshotQuery;
  eq(column: string, value: string | number): SnapshotQuery;
  in(column: string, values: Array<string | number>): SnapshotQuery;
  order(column: string, options: { ascending: boolean }): SnapshotQuery;
}

export interface SupabaseSnapshotClient {
  from(table: 'mcp_undo_snapshots'): SnapshotQuery;
}

interface Row {
  id: number | string;
  project_id: string;
  data: ProjectRecord;
  version_after: number | string;
}

const check = ({ error }: QueryResult): void => {
  if (error) throw new Error(error.message);
};

const snapshotOfRow = (row: Row): UndoSnapshot => ({ id: String(row.id), projectId: row.project_id, record: row.data, versionAfter: Number(row.version_after) });

export function createSupabaseUndoSnapshots(client: SupabaseSnapshotClient, { limit = MCP_UNDO_LIMIT }: { limit?: number } = {}): UndoSnapshots {
  const table = () => client.from('mcp_undo_snapshots');
  return {
    async add(projectId, record, versionAfter) {
      // The owner column is filled in by the database (auth.uid()); the project must be one of the caller's own (policy).
      check(await table().insert({ project_id: projectId, data: record, version_after: versionAfter }));
      const listed = await table().select('id').eq('project_id', projectId).order('id', { ascending: false });
      check(listed);
      const extra = ((listed.data ?? []) as Array<{ id: number | string }>).slice(limit).map((row) => row.id);
      if (extra.length > 0) check(await table().delete().in('id', extra as Array<string | number>));
    },
    async latest(projectId) {
      const found = await table().select('id, project_id, data, version_after').eq('project_id', projectId).order('id', { ascending: false });
      check(found);
      const row = ((found.data ?? []) as Row[])[0];
      return row ? snapshotOfRow(row) : null;
    },
    async setVersionAfter(id, versionAfter) {
      check(await table().update({ version_after: versionAfter }).eq('id', id));
    },
    async remove(id) {
      check(await table().delete().eq('id', id));
    },
    async clear(projectId) {
      check(await table().delete().eq('project_id', projectId));
    },
  };
}

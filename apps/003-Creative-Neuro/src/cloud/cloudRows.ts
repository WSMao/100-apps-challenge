/**
 * The cloud database as the cloud Project Repository sees it (#320): one row per project, owned by
 * one account. Two implementations: Supabase (`supabaseCloudRows.ts`) and a fake for dev, E2E and
 * unit tests (`fakeCloudRows.ts`). Both enforce the owner rule: an account only ever reaches its
 * own rows (the real one by Row Level Security, the fake by filtering on the signed-in user).
 */
import type { ProjectRecord } from '../types/projectRecord.ts';

/** What the Workspace lists: no project content. */
export interface CloudProjectSummaryRow {
  id: string;
  name: string;
  description: string;
  pageCount: number;
  /** The project's own `updatedAt` (ms), what every Project Location shows as "modified". */
  projectUpdatedAt: number;
}

export interface CloudProjectRow extends CloudProjectSummaryRow {
  data: ProjectRecord;
  /** Raised by the database on every write. #325 compares it (atomically, in the database) to detect a newer cloud version. */
  version: number;
}

export interface CloudProjectRows {
  /** Null when the row does not exist or belongs to another account. */
  get(id: string): Promise<CloudProjectRow | null>;
  /**
   * Only the row's `version`, without the project content (#331): what the live check of an open tab
   * compares. Null when the row does not exist or belongs to another account.
   */
  getVersion(id: string): Promise<number | null>;
  list(): Promise<CloudProjectSummaryRow[]>;
  /** Like `list`, plus each project's `pages` (not its nodes or edges): enough to show a project's Pages without loading it (#250 review). */
  listWithPages(): Promise<Array<CloudProjectSummaryRow & { pages: ProjectRecord['pages'] }>>;
  /**
   * Inserts a NEW row for the account; rejects when the id already exists, whoever owns it, so a first
   * upload can never overwrite anything. Resolves to the row's `version`.
   */
  insert(row: Omit<CloudProjectRow, 'version'>): Promise<number>;
  /**
   * Replaces the account's own row ONLY when its stored `version` still equals `baseVersion` (#325): one
   * conditional update in the database, so nothing can slip in between a check and the write. Resolves to
   * the new `version`, or null when no row matched (the cloud is newer, the row is gone, or not ours).
   */
  updateIfVersion(row: Omit<CloudProjectRow, 'version'>, baseVersion: number): Promise<number | null>;
  /** Removes the account's own row; another account's row is untouched. */
  remove(id: string): Promise<void>;
}

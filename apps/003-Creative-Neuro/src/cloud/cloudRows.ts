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
  /** Raised by the database on every write. #325 compares it to detect a newer cloud version. */
  version: number;
}

export interface CloudProjectRows {
  /** Null when the row does not exist or belongs to another account. */
  get(id: string): Promise<CloudProjectRow | null>;
  list(): Promise<CloudProjectSummaryRow[]>;
  /**
   * Inserts a NEW row for the account; rejects when the id already exists, whoever owns it, so a first
   * upload can never overwrite anything. Resolves to the row's `version`.
   */
  insert(row: Omit<CloudProjectRow, 'version'>): Promise<number>;
  /**
   * Inserts or replaces the account's own row; rejects when the id belongs to another account.
   * Resolves to the row's new `version`, which the offline cache keeps as the last-synced one (#323).
   */
  upsert(row: Omit<CloudProjectRow, 'version'>): Promise<number>;
  /** Removes the account's own row; another account's row is untouched. */
  remove(id: string): Promise<void>;
}

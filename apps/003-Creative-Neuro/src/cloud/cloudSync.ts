/**
 * What the rest of the app sees of cloud sync (#323, ADR-0010 point 3): the `同步狀態` of cloud
 * projects, and whether anything is still waiting to be uploaded. The implementation lives in
 * `syncedCloudRepository.ts`; `main.tsx` registers it, so UI code never imports the cloud backend.
 */
import type { ProjectRecord } from '../types/projectRecord.ts';
import { useObservable, type ObservableValue } from '../utils/observableValue.ts';

/** synced = cloud has everything; syncing = uploading now; offline = no network; unsynced = edits wait for an upload that failed. */
export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'unsynced';

/** What happened to one project's unsynced local edits (#325, ADR-0010 points 4 and 5). */
export interface ConflictResolution {
  /** `newer-cloud`: the cloud version changed elsewhere; `orphaned`: the cloud row is gone or not visible. */
  reason: 'newer-cloud' | 'orphaned';
  originalId: string;
  /** The new cloud project holding the local edits (the Conflict copy). */
  copyId: string;
  copyName: string;
}

export interface CloudSync {
  status(projectId: string): SyncStatus;
  /**
   * Tells the listener whenever unsynced local edits were turned into a Conflict copy (#325): the cloud had a
   * newer version of the project, or its row is gone. Returns the unsubscribe function.
   */
  onConflictResolved(listener: (resolution: ConflictResolution) => void): () => void;
  /**
   * Looks at the cloud for a version newer than this device last synced (the focus check, ADR-0008 extended to
   * the cloud). Resolves to the record to show instead of what this tab has, or null when nothing changed
   * (the tab then keeps its Undo history), when offline, or when the project is unknown. Unsynced local edits
   * meeting a newer cloud version become a Conflict copy first (see `onConflictResolved`).
   */
  refreshFromCloud(projectId: string): Promise<ProjectRecord | null>;
  /**
   * The live check of an open tab (#331): reads only the cloud row's version number, never the project.
   * Resolves to true when `refreshFromCloud` has something to do (the cloud version differs from what this
   * device last synced, or the row is gone). False when nothing changed, when offline (no request is made),
   * or when the project is unknown or not synced yet.
   */
  hasCloudChange(projectId: string): Promise<boolean>;
  /**
   * Tells the listener when a project the user may have open was deleted from the cloud elsewhere and had no
   * unsynced edits (the cloud row is gone). Nothing is recreated; the tab must stop editing it. Returns the unsubscribe function.
   */
  onProjectGone(listener: (projectId: string) => void): () => void;
  /** Whether any edit of the signed-in account has not reached the cloud yet. */
  hasUnsynced(): boolean;
  /** A counter that changes whenever any status changes. */
  changes: ObservableValue<number>;
  /** Reads the cache for the signed-in account and uploads what was left over (call after sign-in). */
  resume(): Promise<void>;
  /** After sign-out: drops the in-memory sync state (unsynced list, retry timers) of the account that left. */
  forgetAccount(): void;
  /** Resolves when no upload is running. */
  whenIdle(): Promise<void>;
}

/** How often a visible tab checks the cloud version of its open cloud project (#331). The one place to change it. */
export const CLOUD_POLL_INTERVAL_MS = 5000;

let current: CloudSync | null = null;

export function registerCloudSync(sync: CloudSync | null): void {
  current = sync;
}

export const getCloudSync = (): CloudSync | null => current;

const noChanges: ObservableValue<number> = { get: () => 0, set: () => {}, subscribe: () => () => {} };

/** The status of a cloud project, null when there is no cloud. Re-renders on change. */
export function useCloudSyncStatus(projectId: string): SyncStatus | null {
  const sync = current;
  useObservable(sync?.changes ?? noChanges);
  return sync ? sync.status(projectId) : null;
}

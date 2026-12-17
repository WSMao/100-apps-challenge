/**
 * What the rest of the app sees of cloud sync (#323, ADR-0010 point 3): the `同步狀態` of cloud
 * projects, and whether anything is still waiting to be uploaded. The implementation lives in
 * `syncedCloudRepository.ts`; `main.tsx` registers it, so UI code never imports the cloud backend.
 */
import { useObservable, type ObservableValue } from '../utils/observableValue.ts';

/** synced = cloud has everything; syncing = uploading now; offline = no network; unsynced = edits wait for an upload that failed or is on hold. */
export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'unsynced';

export interface CloudSync {
  status(projectId: string): SyncStatus;
  /** True when the cloud refused to be overwritten because it has a newer version (resolved by #325). */
  isBlockedByNewerCloud(projectId: string): boolean;
  /**
   * True when the project's cloud row is gone or no longer visible to this account but local edits are
   * kept in the cache (never deleted, never uploaded). Such a project is unavailable and not listed.
   * TODO(#325): turn these edits into a conflict copy.
   */
  isOrphanedLocalEdits(projectId: string): boolean;
  /** Whether any edit of the signed-in account has not reached the cloud yet. */
  hasUnsynced(): boolean;
  /** A counter that changes whenever any status changes. */
  changes: ObservableValue<number>;
  /** Reads the cache for the signed-in account and uploads what was left over (call after sign-in). */
  resume(): Promise<void>;
  /** Resolves when no upload is running. */
  whenIdle(): Promise<void>;
}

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

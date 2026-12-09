/**
 * Asks the browser to keep this site's IndexedDB under storage pressure (#132). Without it, storage
 * is "best effort" and the browser may evict every draft when the disk runs low.
 */

export interface StorageManagerLike {
  persisted?: () => Promise<boolean>;
  persist?: () => Promise<boolean>;
}

export type PersistenceResult = 'persisted' | 'denied' | 'unsupported';

export async function requestPersistentStorage(
  storage: StorageManagerLike | undefined
): Promise<PersistenceResult> {
  if (!storage?.persist) return 'unsupported';
  try {
    if (await storage.persisted?.()) return 'persisted';
    return (await storage.persist()) ? 'persisted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

let requested: Promise<PersistenceResult> | null = null;

/** Requests persistence once per page load (after the first successful save). */
export function requestPersistentStorageOnce(): Promise<PersistenceResult> {
  requested ??= requestPersistentStorage(
    (globalThis as { navigator?: { storage?: StorageManagerLike } }).navigator?.storage
  );
  return requested;
}

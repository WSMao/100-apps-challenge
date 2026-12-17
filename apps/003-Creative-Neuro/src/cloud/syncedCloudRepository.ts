/**
 * The cloud Project Repository with a local cache in front (#323, ADR-0010 point 3).
 *
 * Every save is written to IndexedDB (`cloudCache`) first and then uploaded. Offline, saves still
 * succeed: the edits wait in the cache (marked dirty) and upload by themselves when the network
 * returns, when the page is opened again, or when a retry timer fires. Opening a project that was
 * opened before works offline from the cache.
 *
 * The cache remembers the cloud `version` each project was last synced at (`baseVersion`). Before an
 * upload the cloud's current version is compared with it: if the cloud is newer (another device or
 * an external AI edited it), the upload is NOT done and the edit stays local and `unsynced`.
 * TODO(#325): replace that hold with the "conflict copy" behaviour (ADR-0010 point 4).
 *
 * Network and timers are injected (`NetworkMonitor`, `SyncTimers`) so tests can drive them.
 */
import type { CreativeNeuroDB, CloudCacheEntry, ProjectRepository } from '../db/index.ts';
import type { ProjectSummary } from '../types/index.ts';
import { observableValue } from '../utils/observableValue.ts';
import { cloudRowOfRecord, recordOfCloudRow, summaryOfCloudRow } from './cloudProjectRepository.ts';
import type { CloudSync, SyncStatus } from './cloudSync.ts';
import type { CloudProjectRows } from './cloudRows.ts';
import type { NetworkMonitor } from './networkMonitor.ts';

export interface SyncTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const browserTimers: SyncTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const RETRY_BASE_MS = 5000;
const RETRY_MAX_MS = 60000;

export interface SyncedCloudDeps {
  rows: CloudProjectRows;
  database: CreativeNeuroDB;
  network: NetworkMonitor;
  /** The signed-in account's id; null when signed out. */
  currentUserId: () => string | null;
  timers?: SyncTimers;
}

export function createSyncedCloudRepository(deps: SyncedCloudDeps): ProjectRepository & { sync: CloudSync } {
  const { rows, database, network, currentUserId } = deps;
  const timers = deps.timers ?? browserTimers;
  const cache = database.cloudCache;

  const changes = observableValue(0);
  const changed = () => changes.set(changes.get() + 1);

  // What the UI needs synchronously, mirrored from the cache for the signed-in account.
  let hydratedFor: string | null = null;
  const dirty = new Set<string>();
  const blocked = new Set<string>();
  const orphaned = new Set<string>();
  const uploading = new Set<string>();
  const failures = new Map<string, number>();
  const retryTimers = new Map<string, unknown>();
  const chains = new Map<string, Promise<void>>();

  const owner = (): string => {
    const id = currentUserId();
    if (!id) throw new Error('Not signed in: the cloud refuses every request.');
    return id;
  };

  async function hydrate(me: string): Promise<void> {
    if (hydratedFor === me) return;
    dirty.clear();
    blocked.clear();
    orphaned.clear();
    for (const entry of await cache.toArray()) if (entry.ownerId === me && entry.dirty) dirty.add(entry.id);
    hydratedFor = me;
    changed();
  }

  const cachedFor = async (me: string): Promise<CloudCacheEntry[]> =>
    (await cache.toArray()).filter((entry) => entry.ownerId === me);

  function scheduleRetry(id: string): void {
    if (retryTimers.has(id)) return;
    const attempt = failures.get(id) ?? 1;
    const delay = Math.min(RETRY_BASE_MS * 2 ** (attempt - 1), RETRY_MAX_MS);
    retryTimers.set(
      id,
      timers.setTimeout(() => {
        retryTimers.delete(id);
        void upload(id);
      }, delay)
    );
  }

  function clearRetry(id: string): void {
    const handle = retryTimers.get(id);
    if (handle !== undefined) timers.clearTimeout(handle);
    retryTimers.delete(id);
  }

  /** Uploads the project's cached edits, one upload at a time per project; never throws. */
  function upload(id: string): Promise<void> {
    const run = (chains.get(id) ?? Promise.resolve()).then(() => uploadOnce(id));
    chains.set(id, run);
    void run.finally(() => chains.get(id) === run && chains.delete(id));
    return run;
  }

  async function uploadOnce(id: string): Promise<void> {
    const me = currentUserId();
    if (!me || !network.isOnline()) return;
    uploading.add(id);
    changed();
    try {
      // A newer edit may arrive during an upload: go round again until nothing is left to send.
      for (;;) {
        const entry = await cache.get(id);
        if (!entry || !entry.dirty || entry.ownerId !== me) {
          dirty.delete(id);
          return;
        }
        const inCloud = await rows.get(id);
        // Not overwriting what another device or an AI wrote. TODO(#325): conflict copy instead.
        if (inCloud && (entry.baseVersion === null || inCloud.version > entry.baseVersion)) {
          blocked.add(id);
          clearRetry(id);
          return;
        }
        if (inCloud) orphaned.delete(id);
        else if (entry.baseVersion !== null) {
          // Synced before, but the row is gone or not ours any more: never recreate it.
          // TODO(#325): conflict copy. The edits stay in the cache, unlisted.
          orphaned.add(id);
          clearRetry(id);
          return;
        }
        blocked.delete(id);
        const row = cloudRowOfRecord(entry.record);
        // Only a project that was never uploaded inserts a row, and an insert cannot overwrite.
        const version = inCloud ? await rows.upsert(row) : await rows.insert(row);
        const latest = (await cache.get(id)) ?? entry;
        const upToDate = latest.seq === entry.seq;
        await cache.put({ ...latest, baseVersion: version, dirty: !upToDate });
        failures.delete(id);
        clearRetry(id);
        if (upToDate) {
          dirty.delete(id);
          return;
        }
      }
    } catch (error) {
      console.warn('[CloudSync] Upload failed, edits stay on this device:', error);
      failures.set(id, (failures.get(id) ?? 0) + 1);
      scheduleRetry(id);
    } finally {
      uploading.delete(id);
      changed();
    }
  }

  async function uploadAllDirty(): Promise<void> {
    const me = currentUserId();
    if (!me) return;
    await hydrate(me);
    await Promise.all([...dirty].map((id) => upload(id)));
  }

  let reconnecting: Promise<void> = Promise.resolve();
  network.subscribe(() => {
    changed();
    if (network.isOnline()) {
      for (const id of [...failures.keys()]) failures.set(id, 1);
      reconnecting = uploadAllDirty();
    }
  });

  const sync: CloudSync = {
    status(id): SyncStatus {
      if (uploading.has(id)) return 'syncing';
      if (!network.isOnline()) return 'offline';
      return dirty.has(id) ? 'unsynced' : 'synced';
    },
    isBlockedByNewerCloud: (id) => blocked.has(id),
    isOrphanedLocalEdits: (id) => orphaned.has(id),
    hasUnsynced: () => dirty.size > 0,
    changes,
    async resume() {
      await uploadAllDirty();
    },
    async whenIdle() {
      await reconnecting;
      while (chains.size > 0) await Promise.all([...chains.values()]);
    },
  };

  const cachedSummary = (entry: CloudCacheEntry): ProjectSummary => {
    const row = cloudRowOfRecord(entry.record);
    return summaryOfCloudRow(row);
  };

  return {
    sync,
    async save(record) {
      const me = owner();
      await hydrate(me);
      const prior = await cache.get(record.id);
      const mine = prior && prior.ownerId === me ? prior : null;
      const { data } = cloudRowOfRecord(record);
      // Local cache first: if this fails the caller is told, because the edit would be lost.
      await cache.put({ id: record.id, ownerId: me, record: data, baseVersion: mine?.baseVersion ?? null, dirty: true, seq: (mine?.seq ?? 0) + 1 });
      dirty.add(record.id);
      failures.delete(record.id);
      changed();
      await upload(record.id);
    },
    async load(projectId) {
      const me = owner();
      await hydrate(me);
      const cached = await cache.get(projectId);
      const mine = cached && cached.ownerId === me ? cached : null;
      if (!network.isOnline()) {
        if (!mine) throw new Error('Offline, and this cloud project was never opened on this device.');
        return recordOfCloudRow({ data: mine.record });
      }
      let row;
      try {
        row = await rows.get(projectId);
      } catch (error) {
        if (!mine) throw error;
        return recordOfCloudRow({ data: mine.record });
      }
      if (!row && mine && mine.baseVersion !== null) {
        // Online and the row is gone or not visible to this account: unavailable, whatever the cache holds.
        if (mine.dirty) orphaned.add(projectId); // TODO(#325): conflict copy; the edits are kept, not deleted
        else await cache.delete(projectId);
        changed();
        return null;
      }
      if (row) orphaned.delete(projectId);
      if (mine?.dirty) {
        void upload(projectId); // the local edits win until they are uploaded (or #325 resolves a conflict)
        return recordOfCloudRow({ data: mine.record });
      }
      if (!row) {
        if (mine) await cache.delete(projectId);
        return null;
      }
      const record = recordOfCloudRow(row);
      if (record) await cache.put({ id: projectId, ownerId: me, record, baseVersion: row.version, dirty: false, seq: (mine?.seq ?? 0) + 1 });
      return record;
    },
    async list() {
      const me = owner();
      await hydrate(me);
      const local = (await cachedFor(me)).filter((entry) => !orphaned.has(entry.id));
      const pending = local.filter((entry) => entry.dirty).map(cachedSummary);
      if (!network.isOnline()) return local.map(cachedSummary);
      let listed: ProjectSummary[];
      try {
        listed = (await rows.list()).map(summaryOfCloudRow);
      } catch (error) {
        console.warn('[CloudSync] Cloud list unavailable, showing the cached projects:', error);
        return local.map(cachedSummary);
      }
      const listedIds = new Set(listed.map((s) => s.id));
      const kept = pending.filter((p) => {
        const baseVersion = local.find((entry) => entry.id === p.id)?.baseVersion ?? null;
        if (listedIds.has(p.id)) return true;
        if (baseVersion === null) return true; // created here, not uploaded yet
        orphaned.add(p.id); // synced before but gone from the cloud: held, not listed (TODO(#325))
        return false;
      });
      for (const id of listedIds) orphaned.delete(id);
      const keptIds = new Set(kept.map((p) => p.id));
      return [...listed.filter((s) => !keptIds.has(s.id)), ...kept];
    },
    async delete(projectId) {
      const me = owner();
      await rows.remove(projectId);
      await cache.delete(projectId);
      dirty.delete(projectId);
      blocked.delete(projectId);
      orphaned.delete(projectId);
      clearRetry(projectId);
      changed();
      void me;
    },
  };
}

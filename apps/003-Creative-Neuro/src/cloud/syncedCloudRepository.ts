/**
 * The cloud Project Repository with a local cache in front (#323, ADR-0010 point 3).
 *
 * Every save is written to IndexedDB (`cloudCache`) first and then uploaded. Offline, saves still
 * succeed: the edits wait in the cache (marked dirty) and upload by themselves when the network
 * returns, when the page is opened again, or when a retry timer fires. Opening a project that was
 * opened before works offline from the cache.
 *
 * The cache remembers the cloud `version` each project was last synced at (`baseVersion`). An upload
 * of a synced project is ONE conditional update in the database (`updateIfVersion`): it only succeeds
 * while the cloud still has that version, so nothing can overwrite a newer cloud copy (#325).
 * When it is refused because the cloud is newer (another device or an external AI edited it), or the
 * row is gone, the local edits become a new cloud project, the Conflict copy (ADR-0010 points 4 and 5):
 * the original takes the cloud version, the copy keeps the local one, images included.
 *
 * Network and timers are injected (`NetworkMonitor`, `SyncTimers`) so tests can drive them.
 */
import { copyAssets, deleteAsset, markCloudProject, type CreativeNeuroDB, type CloudCacheEntry, type ProjectRepository } from '../db/index.ts';
import { messages } from '../i18n/index.ts';
import type { ProjectSummary } from '../types/index.ts';
import type { ProjectRecord } from '../types/projectRecord.ts';
import { collectAssetIdsFromNode, remapNodeAssetIds } from '../utils/pageClipboard.ts';
import { observableValue } from '../utils/observableValue.ts';
import { cloudRowOfRecord, recordOfCloudRow, summaryOfCloudRow } from './cloudProjectRepository.ts';
import type { CloudSync, ConflictResolution, SyncStatus } from './cloudSync.ts';
import type { CloudProjectRow, CloudProjectRows } from './cloudRows.ts';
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
  /** The clock, for the time in a Conflict copy's name. */
  now?: () => number;
  /** Makes the id of a new Conflict copy. */
  newId?: () => string;
}

/** JSON with sorted keys: the same document compares equal whatever order a database stored its keys in. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Whether the cloud row already holds exactly what we are about to send (an earlier attempt of ours got through). */
const sameContent = (cloud: CloudProjectRow, sent: Omit<CloudProjectRow, 'version'>): boolean =>
  cloud.projectUpdatedAt === sent.projectUpdatedAt && canonicalJson(cloud.data) === canonicalJson(sent.data);

const twoDigits = (n: number) => String(n).padStart(2, '0');
/** `2026-12-17 14:05`, local time. */
const formatLocalTime = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${twoDigits(d.getMonth() + 1)}-${twoDigits(d.getDate())} ${twoDigits(d.getHours())}:${twoDigits(d.getMinutes())}`;
};
const randomId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function createSyncedCloudRepository(deps: SyncedCloudDeps): ProjectRepository & { sync: CloudSync } {
  const { rows, database, network, currentUserId } = deps;
  const timers = deps.timers ?? browserTimers;
  const now = deps.now ?? Date.now;
  const newCopyId = deps.newId ?? (() => randomId('proj'));
  const cache = database.cloudCache;

  const changes = observableValue(0);
  const changed = () => changes.set(changes.get() + 1);

  // What the UI needs synchronously, mirrored from the cache for the signed-in account.
  let hydratedFor: string | null = null;
  const dirty = new Set<string>();
  const uploading = new Set<string>();
  const failures = new Map<string, number>();
  const retryTimers = new Map<string, unknown>();
  const chains = new Map<string, Promise<void>>();
  const cacheLocks = new Map<string, Promise<unknown>>();

  /**
   * One cache read-modify-write at a time per project in this tab (inside it also one database transaction, which
   * protects against other tabs). Without it a save that lands between an upload's read and write is overwritten.
   */
  function withCacheLock<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (cacheLocks.get(id) ?? Promise.resolve()).then(() => database.transaction('rw', cache, work));
    const tail = run.then(
      () => undefined,
      () => undefined
    );
    cacheLocks.set(id, tail);
    void tail.then(() => cacheLocks.get(id) === tail && cacheLocks.delete(id));
    return run;
  }

  const owner = (): string => {
    const id = currentUserId();
    if (!id) throw new Error('Not signed in: the cloud refuses every request.');
    return id;
  };

  async function hydrate(me: string): Promise<void> {
    if (hydratedFor === me) return;
    dirty.clear();
    for (const entry of await cache.toArray()) if (entry.ownerId === me && entry.dirty) dirty.add(entry.id);
    hydratedFor = me;
    changed();
  }

  const cachedFor = async (me: string): Promise<CloudCacheEntry[]> =>
    (await cache.toArray()).filter((entry) => entry.ownerId === me && !entry.gone);

  const goneListeners = new Set<(projectId: string) => void>();
  /** The cloud row of a synced, unedited project is gone: leave a tombstone (so no save recreates it) and tell the tabs. */
  async function markGone(entry: CloudCacheEntry): Promise<void> {
    await cache.put({ ...entry, dirty: false, gone: true, seq: entry.seq + 1 });
    dirty.delete(entry.id);
    clearRetry(entry.id);
    changed();
    for (const listener of [...goneListeners]) {
      try {
        listener(entry.id);
      } catch (error) {
        console.warn('[CloudSync] A deleted-project listener failed:', error);
      }
    }
  }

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

  const listeners = new Set<(resolution: ConflictResolution) => void>();
  const resolving = new Map<string, Promise<ConflictResolution | null>>();

  /**
   * Turns the project's unsynced local edits into a new cloud project (the Conflict copy) and brings the
   * original back in line with the cloud: the cloud's version when it is newer, nothing when its row is
   * gone. Neither side loses an edit: the copy is written to the cache (dirty, so it uploads even after a
   * crash) before the original is touched. Resolves to null when there was nothing to resolve.
   */
  function resolveConflict(
    id: string,
    reason: ConflictResolution['reason'],
    cloudRow: CloudProjectRow | null
  ): Promise<ConflictResolution | null> {
    const running = resolving.get(id);
    if (running) return running;
    const run = doResolve(id, reason, cloudRow);
    resolving.set(id, run);
    void run.then(
      () => resolving.delete(id),
      () => resolving.delete(id)
    );
    return run;
  }

  async function doResolve(
    id: string,
    reason: ConflictResolution['reason'],
    cloudRow: CloudProjectRow | null
  ): Promise<ConflictResolution | null> {
    const me = currentUserId();
    const first = await cache.get(id);
    if (!me || !first || !first.dirty || first.ownerId !== me) return null;

    const copyId = newCopyId();
    markCloudProject(copyId); // its images go to cloud storage
    const assetIdsOf = (record: ProjectRecord): Set<string> => {
      const found = new Set<string>();
      for (const node of Object.values(record.nodes)) collectAssetIdsFromNode(node, found);
      return found;
    };
    // Images first (they may live in cloud storage, outside any database transaction). The edit that is written
    // below can differ from `first` (the user kept editing): if it holds an image not copied yet, copy that too and
    // look again, so every image of the written record is remapped.
    const remap = new Map<string, string>();
    const tried = new Set<string>();
    const stamp = now();
    let done: { name: string; originalClean: boolean } | null = null;
    for (let round = 0; ; round++) {
      const snapshot = round === 0 ? first : await cache.get(id);
      if (!snapshot || !snapshot.dirty || snapshot.ownerId !== me) break;
      const missing = [...assetIdsOf(snapshot.record)].filter((assetId) => !tried.has(assetId));
      for (const assetId of missing) tried.add(assetId);
      if (missing.length > 0) for (const [from, to] of await copyAssets(missing, id, copyId, database, () => randomId('asset'))) remap.set(from, to);

      // One database transaction: another tab resolving the same project at the same time finds nothing left
      // to resolve, so there is exactly one copy. The newest local edit goes into it.
      const outcome = await database.transaction('rw', cache, async () => {
        const latest = await cache.get(id);
        if (!latest || !latest.dirty || latest.ownerId !== me) return 'nothing' as const;
        if ([...assetIdsOf(latest.record)].some((assetId) => !tried.has(assetId))) return 'more-images' as const;
        const name = messages().cloudSync.conflictCopyName(latest.record.name, formatLocalTime(stamp));
        const nodes = structuredClone(latest.record.nodes);
        for (const node of Object.values(nodes)) remapNodeAssetIds(node, remap);
        const copy: ProjectRecord = {
          ...latest.record,
          id: copyId,
          name,
          pages: Object.fromEntries(Object.entries(latest.record.pages).map(([pageId, page]) => [pageId, { ...page, projectId: copyId }])),
          nodes,
          location: { kind: 'cloud' },
          createdAt: stamp,
          updatedAt: stamp,
        };
        // The copy is written (dirty, so it uploads even after a crash) before the original is touched.
        await cache.put({ id: copyId, ownerId: me, record: copy, baseVersion: null, dirty: true, seq: 1 });
        if (reason === 'newer-cloud' && cloudRow) {
          const cloudRecord = recordOfCloudRow(cloudRow);
          // An unreadable cloud copy cannot be shown: keep the local edits on the original as well.
          await cache.put({ id, ownerId: me, record: cloudRecord ?? latest.record, baseVersion: cloudRow.version, dirty: !cloudRecord, seq: latest.seq + 1 });
          return { name, originalClean: Boolean(cloudRecord) };
        }
        await cache.delete(id);
        return { name, originalClean: true };
      });
      if (outcome === 'more-images') continue;
      if (outcome !== 'nothing') done = outcome;
      break;
    }
    if (!done) {
      for (const copiedId of remap.values()) await deleteAsset(copiedId, copyId, database).catch(() => undefined);
      return null;
    }
    const copyName = done.name;
    dirty.add(copyId);
    if (done.originalClean) dirty.delete(id);
    failures.delete(id);
    clearRetry(id);
    changed();

    const resolution: ConflictResolution = { reason, originalId: id, copyId, copyName };
    for (const listener of [...listeners]) {
      try {
        listener(resolution);
      } catch (error) {
        console.warn('[CloudSync] A conflict listener failed:', error);
      }
    }
    void upload(copyId); // a first upload (insert); on failure it stays unsynced and retries
    return resolution;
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
        const row = cloudRowOfRecord(entry.record);
        let version: number | null;
        if (entry.baseVersion === null) {
          // A project never uploaded inserts its row, and an insert cannot overwrite anything.
          try {
            version = await rows.insert(row);
          } catch (error) {
            const existing = await rows.get(id);
            if (!existing) throw error; // not a clash with our own row: a network or permission problem, retry later
            if (!sameContent(existing, row)) {
              await resolveConflict(id, 'newer-cloud', existing); // never synced here, yet the cloud has it
              return;
            }
            version = existing.version; // our own earlier insert whose answer was lost: nothing to resolve
          }
        } else {
          // Atomic in the database: only succeeds while the cloud still has the version we synced.
          version = await rows.updateIfVersion(row, entry.baseVersion);
          if (version === null) {
            const current = await rows.get(id);
            if (!current) {
              await resolveConflict(id, 'orphaned', null); // the row is gone or not ours any more
              return;
            }
            if (current.version <= entry.baseVersion) throw new Error('The cloud refused the update although its version is unchanged.');
            if (!sameContent(current, row)) {
              await resolveConflict(id, 'newer-cloud', current);
              return;
            }
            version = current.version; // our own earlier write whose answer was lost (or finished while a save read the old version)
          }
        }
        const upToDate = await withCacheLock(id, async () => {
          const latest = (await cache.get(id)) ?? entry;
          const same = latest.seq === entry.seq;
          await cache.put({ ...latest, baseVersion: version, dirty: !same });
          return same;
        });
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
    onConflictResolved(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async hasCloudChange(projectId) {
      const me = currentUserId();
      if (!me || !network.isOnline()) return false;
      await hydrate(me);
      const entry = await cache.get(projectId);
      if (!entry || entry.ownerId !== me) return false;
      if (entry.gone) return true;
      if (entry.baseVersion === null) return false; // created here, not uploaded yet: nothing to compare
      try {
        const version = await rows.getVersion(projectId);
        return version === null || version !== entry.baseVersion;
      } catch {
        return false;
      }
    },
    async refreshFromCloud(projectId) {
      const me = currentUserId();
      if (!me || !network.isOnline()) return null;
      await hydrate(me);
      const entry = await cache.get(projectId);
      if (!entry || entry.ownerId !== me) return null;
      if (entry.gone) {
        for (const listener of [...goneListeners]) listener(projectId); // another tab of this browser found it deleted
        return null;
      }
      let row: CloudProjectRow | null;
      try {
        row = await rows.get(projectId);
      } catch {
        return null;
      }
      if (!row) {
        if (entry.baseVersion === null) return null; // created here, not uploaded yet
        if (entry.dirty) await resolveConflict(projectId, 'orphaned', null);
        else await markGone(entry);
        changed();
        return null;
      }
      if (entry.dirty) {
        // Local edits: uploading finds out whether the cloud is newer, and resolves it if so.
        await upload(projectId);
        const after = await cache.get(projectId);
        return after && !after.dirty && after.seq !== entry.seq ? recordOfCloudRow({ data: after.record }) : null;
      }
      if (entry.baseVersion !== null && row.version <= entry.baseVersion) return null;
      const record = recordOfCloudRow(row);
      if (record) await cache.put({ ...entry, record, baseVersion: row.version, dirty: false, seq: entry.seq + 1 });
      return record;
    },
    onProjectGone(listener) {
      goneListeners.add(listener);
      return () => goneListeners.delete(listener);
    },
    forgetAccount() {
      for (const id of [...retryTimers.keys()]) clearRetry(id);
      dirty.clear();
      failures.clear();
      hydratedFor = null;
      changed();
    },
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
      const { data } = cloudRowOfRecord(record);
      await withCacheLock(record.id, async () => {
        const prior = await cache.get(record.id);
        const mine = prior && prior.ownerId === me ? prior : null;
        if (mine?.gone) throw new Error('This project was deleted from the cloud on another device; it is not saved again.');
        // Local cache first: if this fails the caller is told, because the edit would be lost.
        await cache.put({ id: record.id, ownerId: me, record: data, baseVersion: mine?.baseVersion ?? null, dirty: true, seq: (mine?.seq ?? 0) + 1 });
      });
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
      if (mine?.gone) {
        // Deleted elsewhere: only a row that is back in the cloud (the same id made again) makes it a project again.
        if (!network.isOnline()) return null;
        const back = await rows.get(projectId).catch(() => null);
        if (!back) return null;
        const record = recordOfCloudRow(back);
        if (record) await cache.put({ id: projectId, ownerId: me, record, baseVersion: back.version, dirty: false, seq: mine.seq + 1 });
        return record;
      }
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
        // Unsynced edits are kept as a Conflict copy under a new id; a clean cache entry is just dropped.
        if (mine.dirty) await resolveConflict(projectId, 'orphaned', null);
        else await markGone(mine);
        changed();
        return null;
      }
      if (mine?.dirty) {
        void upload(projectId); // the local edits show until they are uploaded (a newer cloud makes a Conflict copy)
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
      const local = await cachedFor(me);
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
      const kept: ProjectSummary[] = [];
      for (const p of pending) {
        const baseVersion = local.find((entry) => entry.id === p.id)?.baseVersion ?? null;
        if (listedIds.has(p.id) || baseVersion === null) {
          kept.push(p); // still in the cloud, or created here and not uploaded yet
          continue;
        }
        // Synced before but gone from the cloud: its edits become a Conflict copy.
        const resolution = await resolveConflict(p.id, 'orphaned', null);
        const copy = resolution && (await cache.get(resolution.copyId));
        if (copy) kept.push(cachedSummary(copy));
      }
      const keptIds = new Set(kept.map((p) => p.id));
      return [...listed.filter((s) => !keptIds.has(s.id)), ...kept];
    },
    async delete(projectId) {
      const me = owner();
      await rows.remove(projectId);
      await cache.delete(projectId);
      dirty.delete(projectId);
      clearRetry(projectId);
      changed();
      void me;
    },
  };
}

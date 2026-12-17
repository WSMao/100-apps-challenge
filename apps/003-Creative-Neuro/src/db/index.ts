/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Layer 1 Dexie.js v4 IndexedDB Persistence Engine
 *
 * Conforms to:
 * - Dexie v4 class CreativeNeuroDB
 * - Tables: 'projects', 'settings'
 * - Debounced auto-save listener (500ms) with beforeunload flush
 * - Preloaded interactive seed data loader on initial launch
 * - In-memory fallback for private/restricted browser environments
 * - Isolated per-session timers and robust schema validation
 */

import Dexie, { type Table } from 'dexie';
import { requestPersistentStorageOnce } from './persistentStorage.ts';
import { reportSaveOutcome } from './storageHealth.ts';
import { isRepairableProjectRecord, normalizeProjectRecord } from '../types/projectRecord.ts';
import type {
  ProjectSummary,
} from '../types/index.ts';
import { normalizeProjectLocation } from '../types/index.ts';
import { useProjectStore } from '../store/projectStore.ts';
import {
  SEED_PROJECT,
  createSeedProject,
} from '../store/seedData.ts';

// ============================================================================
// 1. Table Record Schemas
// ============================================================================

// `location` is absent on records saved before #134 and is read as a draft (not indexed, so no
// schema bump). The single declaration lives with the store types.
export type { ProjectRecord } from '../types/projectRecord.ts';
import type { ProjectRecord } from '../types/projectRecord.ts';
import { sameNodesIgnoringTemporary, withoutTemporaryNodes } from '../utils/temporaryNodes.ts';

export interface SettingRecord {
  key: string;
  value: unknown;
}

/** One cloud project's local copy (#323). `baseVersion` is the cloud `version` it was last synced at (#325 compares it). */
export interface CloudCacheEntry {
  id: string;
  ownerId: string;
  record: ProjectRecord;
  baseVersion: number | null;
  /** True while the record has edits the cloud does not have yet. */
  dirty: boolean;
  /** Raised by every local edit, so an upload only clears `dirty` when no newer edit arrived meanwhile. */
  seq: number;
  /**
   * A tombstone: this project was synced before and its cloud row is gone (deleted on another device).
   * It stays so no later save can insert the row again; it is never listed, loaded or uploaded.
   */
  gone?: true;
}

export interface AssetRecord {
  id: string;
  projectId: string;
  mimeType: string;
  blob?: Blob;
  dataUrl?: string;
  fileName?: string;
  width?: number;
  height?: number;
  createdAt: number;
}

// ============================================================================
// 2. Dexie Database Definition (with In-Memory Fallback for Node/Private Modes)
// ============================================================================

const hasNativeIndexedDB = (): boolean =>
  typeof globalThis !== 'undefined' &&
  typeof (globalThis as { indexedDB?: unknown }).indexedDB !== 'undefined' &&
  (globalThis as { indexedDB?: unknown }).indexedDB !== null;

/**
 * Copies a value the way IndexedDB stores it: plain objects and arrays are copied, while platform
 * objects such as a FileSystemFileHandle (or a Blob) are kept as they are, since IndexedDB can store
 * them but `structuredClone` would strip a class instance down to a plain object.
 */
function cloneForStorage<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cloneForStorage(item)) as T;
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = cloneForStorage(item);
    return copy as T;
  }
  return value;
}

function createInMemoryTable<T extends object, K extends string>(
  primaryKey: string
): Table<T, K> {
  const store = new Map<K, T>();

  return {
    get: async (key: K) => {
      const val = store.get(key);
      return val ? cloneForStorage(val) : undefined;
    },
    put: async (item: T) => {
      const key = (item as Record<string, unknown>)[primaryKey] as K;
      store.set(key, cloneForStorage(item));
      return key;
    },
    add: async (item: T) => {
      const key = (item as Record<string, unknown>)[primaryKey] as K;
      store.set(key, cloneForStorage(item));
      return key;
    },
    delete: async (key: K) => {
      store.delete(key);
    },
    clear: async () => {
      store.clear();
    },
    count: async () => store.size,
    toArray: async () => Array.from(store.values()).map((v) => cloneForStorage(v)),
    toCollection: () => ({ primaryKeys: async () => Array.from(store.keys()) }),
  } as unknown as Table<T, K>;
}

export class CreativeNeuroDB extends Dexie {
  projects!: Table<ProjectRecord, string>;
  settings!: Table<SettingRecord, string>;
  assets!: Table<AssetRecord, string>;
  /** One light row per project for listing without reading project content (#129). */
  summaries!: Table<ProjectSummary, string>;
  /** The local copy of each cloud project, written before every upload (#323). */
  cloudCache!: Table<CloudCacheEntry, string>;
  /** False when the browser offers no IndexedDB: data lives in memory and is lost on close. */
  readonly persistent: boolean = hasNativeIndexedDB();

  constructor() {
    super('CreativeNeuroDB');
    this.version(1).stores({
      projects: 'id, name, updatedAt, createdAt',
      settings: 'key',
    });
    this.version(2).stores({
      projects: 'id, name, updatedAt, createdAt',
      settings: 'key',
      assets: 'id, projectId, createdAt',
    });
    // v3 only adds `summaries`; rows for existing projects are built on first list (#129).
    this.version(3).stores({
      projects: 'id, name, updatedAt, createdAt',
      settings: 'key',
      assets: 'id, projectId, createdAt',
      summaries: 'id, updatedAt',
    });

    // v4 adds `cloudCache`: cloud projects' local copies, with what still has to be uploaded (#323).
    this.version(4).stores({
      projects: 'id, name, updatedAt, createdAt',
      settings: 'key',
      assets: 'id, projectId, createdAt',
      summaries: 'id, updatedAt',
      cloudCache: 'id, ownerId',
    });

    if (!hasNativeIndexedDB()) {
      this.cloudCache = createInMemoryTable<CloudCacheEntry, string>('id');
      this.projects = createInMemoryTable<ProjectRecord, string>('id');
      this.settings = createInMemoryTable<SettingRecord, string>('key');
      this.assets = createInMemoryTable<AssetRecord, string>('id');
      this.summaries = createInMemoryTable<ProjectSummary, string>('id');
      Object.assign(this, {
        transaction: async (...args: unknown[]) => {
          const callback = args[args.length - 1];
          if (typeof callback === 'function') {
            return await callback();
          }
          return undefined;
        },
        close: () => {},
      });
    }
  }
}

export const db = new CreativeNeuroDB();

// ============================================================================
// 2b. Project Repository (#134)
// ============================================================================

/**
 * Storage backend for whole projects. IndexedDB is the only implementation today;
 * local files (#136) and a future cloud backend plug in behind the same interface.
 */
export interface ProjectRepository {
  /** Returns the sanitized record, or null when missing or unrecoverably corrupted. */
  load(projectId: string): Promise<ProjectRecord | null>;
  save(record: ProjectRecord): Promise<void>;
  list(): Promise<ProjectSummary[]>;
  delete(projectId: string): Promise<void>;
}

export type ProjectChange = { kind: 'saved' | 'deleted'; projectId: string };
const changeListeners = new WeakMap<CreativeNeuroDB, Set<(change: ProjectChange) => void>>();

/** Notifies `listener` after each project this tab saves to or deletes from `database`. */
export function onProjectChange(
  database: CreativeNeuroDB,
  listener: (change: ProjectChange) => void
): () => void {
  let listeners = changeListeners.get(database);
  if (!listeners) {
    listeners = new Set();
    changeListeners.set(database, listeners);
  }
  listeners.add(listener);
  return () => listeners!.delete(listener);
}

const emitProjectChange = (database: CreativeNeuroDB, change: ProjectChange) =>
  changeListeners.get(database)?.forEach((listener) => listener(change));

/**
 * Every table a project write touches: the repository writes `projects` and `summaries`, and the
 * last-active setting goes to `settings`. A Dexie transaction must name all of them (#129).
 */
export const projectWriteTables = (database: CreativeNeuroDB) => [
  database.projects,
  database.summaries,
  database.settings,
];

const summaryOf = (record: ProjectRecord): ProjectSummary => {
  const location = normalizeProjectLocation(record.location);
  return {
    id: record.id,
    name: record.name,
    description: record.description ?? '',
    updatedAt: record.updatedAt,
    pageCount: record.pageIds?.length || Object.keys(record.pages || {}).length,
    locationKind: location.kind,
    ...(location.kind === 'file' ? { fileName: location.fileName } : {}),
  };
};

export function createIndexedDbProjectRepository(
  database: CreativeNeuroDB = db
): ProjectRepository {
  return {
    async load(projectId) {
      const raw = await database.projects.get(projectId);
      return raw ? validateAndSanitizeProjectRecord(raw) : null;
    },
    async save(record) {
      // A temporary preview node (#310) never reaches storage, so no other tab, copy or file sees it.
      record = { ...record, nodes: withoutTemporaryNodes(record.nodes) };
      // Project and summary together, or a failed second write would leave the list stale (#168).
      await database.transaction('rw', [database.projects, database.summaries], async () => {
        await database.projects.put(record);
        await database.summaries.put(summaryOf(record));
      });
      emitProjectChange(database, { kind: 'saved', projectId: record.id });
    },
    /** Reads summaries only; projects stored without one (older versions) get it built once. */
    async list() {
      const [summaries, keys] = await Promise.all([
        database.summaries.toArray(),
        database.projects.toCollection().primaryKeys() as Promise<string[]>,
      ]);
      const stored = new Set(keys);
      // A summary from before #174 lacks the description: rebuild it once, like a missing one.
      const current = (s: ProjectSummary) => stored.has(s.id) && s.description !== undefined;
      const listed = new Map(summaries.filter(current).map((s) => [s.id, s]));
      for (const stale of summaries.filter((s) => !stored.has(s.id))) {
        await database.summaries.delete(stale.id);
      }
      for (const id of keys.filter((key) => !listed.has(key))) {
        const raw = await database.projects.get(id);
        const record = raw ? validateAndSanitizeProjectRecord(raw) : null;
        if (!record) continue;
        const summary = summaryOf(record);
        await database.summaries.put(summary);
        listed.set(id, summary);
      }
      return [...listed.values()];
    },
    async delete(projectId) {
      await database.transaction('rw', [database.projects, database.summaries], async () => {
        await database.projects.delete(projectId);
        await database.summaries.delete(projectId);
      });
      emitProjectChange(database, { kind: 'deleted', projectId });
    },
  };
}

const repositories = new WeakMap<CreativeNeuroDB, ProjectRepository>();

// The cloud backend (#320), set once at start-up by the app; unit tests set their own.
let cloudRepository: ProjectRepository | null = null;

/** Ids of projects known to be in the cloud (seen by a cloud load, list or save): where their images live. */
const cloudProjectIds = new Set<string>();

/** Records that a project (e.g. a Conflict copy about to be uploaded, #325) lives in the cloud, so its images go to cloud storage. */
export function markCloudProject(projectId: string): void {
  cloudProjectIds.add(projectId);
}
/** Undoes `markCloudProject` when an upload is abandoned (#324), so nothing treats the id as a cloud project. */
export function forgetCloudProject(projectId: string): void {
  cloudProjectIds.delete(projectId);
}

/** The cloud backend, null when there is none. */
export const getCloudRepository = (): ProjectRepository | null => cloudRepository;

/** Installs (or with null removes) the cloud backend that `Cloud` projects are saved to. */
export function registerCloudRepository(repository: ProjectRepository | null): void {
  cloudRepository = repository;
}

/**
 * The one place that chooses a backend (#320, ADR-0010): a project goes to the cloud when its
 * Project Location is `cloud`, otherwise to IndexedDB (drafts, and file projects' browser cache).
 * Callers just use a `ProjectRepository`. A cloud failure never hides local projects: listing and
 * opening fall back to what is local; saving and deleting report the failure to the caller.
 */
function createRoutedRepository(database: CreativeNeuroDB, local: ProjectRepository): ProjectRepository {
  const cloud = () => cloudRepository;
  const unreachable = (action: string, error: unknown) =>
    console.warn(`[CreativeNeuroDB] Cloud projects unavailable while ${action}:`, error);
  return {
    async load(projectId) {
      const found = await local.load(projectId);
      if (found || !cloud()) return found;
      try {
        const loaded = await cloud()!.load(projectId);
        if (loaded) cloudProjectIds.add(projectId);
        return loaded;
      } catch (error) {
        unreachable('opening a project', error);
        return null;
      }
    },
    async save(record) {
      if (normalizeProjectLocation(record.location).kind !== 'cloud') return local.save(record);
      if (!cloud()) throw new Error('Cloud projects are not available.');
      await cloud()!.save(record);
      cloudProjectIds.add(record.id);
      emitProjectChange(database, { kind: 'saved', projectId: record.id });
    },
    async list() {
      const localSummaries = await local.list();
      if (!cloud()) return localSummaries;
      try {
        const cloudSummaries = await cloud()!.list();
        for (const summary of cloudSummaries) cloudProjectIds.add(summary.id);
        return [...localSummaries, ...cloudSummaries];
      } catch (error) {
        unreachable('listing projects', error);
        return localSummaries;
      }
    },
    async delete(projectId) {
      if ((await database.projects.get(projectId)) || !cloud()) return local.delete(projectId);
      await cloud()!.delete(projectId);
      cloudProjectIds.delete(projectId);
      emitProjectChange(database, { kind: 'deleted', projectId });
    },
  };
}

/** The repository for a database, created once and reused. */
export function repositoryFor(database: CreativeNeuroDB = db): ProjectRepository {
  let repo = repositories.get(database);
  if (!repo) {
    repo = createRoutedRepository(database, createIndexedDbProjectRepository(database));
    repositories.set(database, repo);
  }
  return repo;
}

export const projectRepository: ProjectRepository = repositoryFor(db);

// ============================================================================
// 3. Auto-Save Session Management & State Serialization
// ============================================================================

export interface AutoSaveSession {
  store: typeof useProjectStore;
  database: CreativeNeuroDB;
  debounceMs: number;
  timer: ReturnType<typeof setTimeout> | null;
  /** State captured by the pending debounce timer (null when nothing is pending). */
  pendingState: ReturnType<typeof useProjectStore.getState> | null;
  /** The document as last written by this session (null before the first write). */
  lastSaved: DocumentRefs | null;
  unsubscribe: () => void;
}

const activeAutoSaveSessions = new Set<AutoSaveSession>();

type StoreSnapshot = ReturnType<typeof useProjectStore.getState>;

/** The parts of the store that make up the saved document (everything else is UI state). */
export interface DocumentRefs {
  project: StoreSnapshot['project'];
  boards: StoreSnapshot['boards'];
  pages: StoreSnapshot['pages'];
  nodes: StoreSnapshot['nodes'];
  edges: StoreSnapshot['edges'];
  activePageId: StoreSnapshot['activePageId'];
  projectLocation: StoreSnapshot['projectLocation'];
}

export const documentRefsOf = (state: StoreSnapshot): DocumentRefs => ({
  project: state.project,
  boards: state.boards,
  pages: state.pages,
  nodes: state.nodes,
  edges: state.edges,
  activePageId: state.activePageId,
  projectLocation: state.projectLocation,
});

/**
 * Whether two states hold the same document. Immer gives every edited part a new reference, so this
 * catches any edit without relying on actions to bump `project.updatedAt` (#126).
 */
export function sameDocument(a: DocumentRefs, b: DocumentRefs): boolean {
  return (
    a.project === b.project &&
    a.boards === b.boards &&
    a.pages === b.pages &&
    sameNodesIgnoringTemporary(a.nodes, b.nodes) &&
    a.edges === b.edges &&
    a.activePageId === b.activePageId &&
    a.projectLocation === b.projectLocation
  );
}

/** Writes the project and marks it last-active. Resolves to false when the write failed. */
export async function saveProjectToDb(
  state: ReturnType<typeof useProjectStore.getState>,
  database: CreativeNeuroDB = db
): Promise<boolean> {
  const projectRecord: ProjectRecord = {
    ...state.project,
    activePageId: state.activePageId,
    boards: state.boards,
    pages: state.pages,
    nodes: state.nodes,
    edges: state.edges,
    location: state.projectLocation,
    updatedAt: Date.now(),
  };

  try {
    // Not one transaction: the project's change event must follow its commit (other tabs reload it).
    await repositoryFor(database).save(projectRecord);
    await database.settings.put({ key: 'lastActiveProjectId', value: projectRecord.id });
    reportSaveOutcome(null);

    // Something worth keeping exists now: ask the browser not to evict it (#132).
    void requestPersistentStorageOnce();

    return true;
  } catch (error) {
    // Shown to the user as a notice (#127); a warning here keeps the details for debugging.
    console.warn('[CreativeNeuroDB] Failed to save project to IndexedDB:', error);
    reportSaveOutcome(error, projectRecord.location?.kind === 'cloud' ? 'cloud' : 'browser');
    return false;
  }
}

type StoreState = ReturnType<typeof useProjectStore.getState>;

function cancelPendingSave(session: AutoSaveSession): void {
  if (session.timer) clearTimeout(session.timer);
  session.timer = null;
  session.pendingState = null;
}

function scheduleSave(session: AutoSaveSession, state: StoreState): void {
  cancelPendingSave(session);
  session.pendingState = state;
  session.timer = setTimeout(() => {
    session.timer = null;
    session.pendingState = null;
    void writeSessionNow(session, state, { skipIfUnchanged: true });
  }, session.debounceMs);
}

/**
 * Writes `state` immediately. It is recorded as saved only after a successful write; a failed
 * write of the current project is re-scheduled so the next flush or debounce retries it.
 */
async function writeSessionNow(
  session: AutoSaveSession,
  state: StoreState,
  { skipIfUnchanged = false }: { skipIfUnchanged?: boolean } = {}
): Promise<void> {
  if (skipIfUnchanged && session.lastSaved && sameDocument(documentRefsOf(state), session.lastSaved)) {
    return;
  }

  const saved = await saveProjectToDb(state, session.database);
  if (saved) {
    session.lastSaved = documentRefsOf(state);
    return;
  }
  const current = session.store.getState();
  if (!session.timer && activeAutoSaveSessions.has(session) && current.project.id === state.project.id) {
    scheduleSave(session, current);
  }
}

/**
 * Subscribes to store modifications and commits to IndexedDB after a debounced interval.
 * Isolates timer and signature state per session to avoid cross-instance collisions.
 */
export function setupAutoSave(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db,
  debounceMs: number = 500
): () => void {
  // Teardown pre-existing session for this exact store and database pair
  for (const existing of activeAutoSaveSessions) {
    if (existing.store === store && existing.database === database) {
      cancelPendingSave(existing);
      existing.unsubscribe();
      activeAutoSaveSessions.delete(existing);
    }
  }

  const session: AutoSaveSession = {
    store,
    database,
    debounceMs,
    timer: null,
    pendingState: null,
    lastSaved: null,
    unsubscribe: () => {},
  };
  activeAutoSaveSessions.add(session);

  const unsub = store.subscribe((currentState, previousState) => {
    // UI-only changes (selection, hover, tool mode) leave the document untouched.
    if (sameDocument(documentRefsOf(currentState), documentRefsOf(previousState))) return;

    // Switching or creating a project replaces the whole store, so a pending save belongs to the
    // project being left: write it now instead of dropping it (#123).
    const pending = session.timer ? session.pendingState : null;
    if (pending && pending.project.id !== currentState.project.id) {
      cancelPendingSave(session);
      void writeSessionNow(session, pending);
    }

    scheduleSave(session, currentState);
  });

  session.unsubscribe = unsub;

  return () => {
    cancelPendingSave(session);
    activeAutoSaveSessions.delete(session);
    unsub();
  };
}

/**
 * Records the store's current state as already saved, so the pending debounced save is skipped.
 * Used after loading a project from storage: opening is not an edit and must not bump `updatedAt`.
 */
export function markAutoSaveSynced(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db
): void {
  for (const session of activeAutoSaveSessions) {
    if (session.store === store && session.database === database) {
      session.lastSaved = documentRefsOf(store.getState());
    }
  }
}

/** Whether an edit is waiting for its debounced save. */
export function hasPendingAutoSave(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db
): boolean {
  for (const session of activeAutoSaveSessions) {
    if (session.store === store && session.database === database && session.timer) return true;
  }
  return false;
}

/**
 * Immediately flushes any pending debounced save to IndexedDB.
 */
export async function flushAutoSave(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db
): Promise<void> {
  for (const session of activeAutoSaveSessions) {
    if (session.store === store && session.database === database) {
      cancelPendingSave(session);
    }
  }
  await saveProjectToDb(store.getState(), database);
}

/**
 * Writes every session that has a pending debounced save, and nothing else.
 * Sessions without a pending timer have no unsaved change, so they are skipped.
 */
export function flushPendingAutoSaves(): void {
  for (const session of activeAutoSaveSessions) {
    if (!session.timer) continue;
    cancelPendingSave(session);
    void writeSessionNow(session, session.store.getState());
  }
}

/**
 * Flushes pending saves when the page is hidden or unloaded (#125).
 * `visibilitychange → hidden` and `pagehide` fire reliably (including mobile and tab
 * discarding) and earlier than `beforeunload`, which is kept as a last resort.
 */
export function registerPageLifecycleFlush(
  win: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  doc: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & {
    visibilityState: string;
  }
): () => void {
  const onVisibilityChange = () => {
    if (doc.visibilityState === 'hidden') flushPendingAutoSaves();
  };
  const onPageLeave = () => flushPendingAutoSaves();

  doc.addEventListener('visibilitychange', onVisibilityChange);
  win.addEventListener('pagehide', onPageLeave);
  win.addEventListener('beforeunload', onPageLeave);

  return () => {
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    win.removeEventListener('pagehide', onPageLeave);
    win.removeEventListener('beforeunload', onPageLeave);
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  registerPageLifecycleFlush(window, document);
}

// ============================================================================
// 4. Schema Validation & Seed Loader
// ============================================================================

/**
 * Validates and normalizes a raw project record from storage (#130: the same normalization as
 * `setProject`). Returns null when it cannot be repaired (no id, or no pages).
 */
export function validateAndSanitizeProjectRecord(record: unknown): ProjectRecord | null {
  return isRepairableProjectRecord(record) ? normalizeProjectRecord(record) : null;
}

export async function seedDatabase(
  database: CreativeNeuroDB = db
): Promise<ProjectRecord> {
  const seed = createSeedProject();
  const seedRecord: ProjectRecord = {
    ...seed.project,
    boards: seed.boards,
    pages: seed.pages,
    nodes: seed.nodes,
    edges: seed.edges,
    // A newly seeded demo is a fresh draft: its countdown starts now, not at the seed's fixed date.
    updatedAt: Date.now(),
  };

  await database.transaction('rw', projectWriteTables(database), async () => {
    await repositoryFor(database).save(seedRecord);
    await database.settings.put({
      key: 'lastActiveProjectId',
      value: seedRecord.id,
    });
  });

  return seedRecord;
}

/** Seeds the demo project on first launch (empty database). */
export async function ensureSeeded(database: CreativeNeuroDB = db): Promise<void> {
  // Local projects only: a cloud project does not replace the demo draft (#320).
  if ((await database.projects.count()) === 0) {
    console.log('[CreativeNeuroDB] First launch detected. Seeding interactive demo project...');
    await seedDatabase(database);
  }
}

export async function resetDatabaseToSeed(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db
): Promise<void> {
  for (const session of activeAutoSaveSessions) {
    if (session.store === store && session.database === database) {
      cancelPendingSave(session);
    }
  }

  const seed = createSeedProject();
  const seedRecord: ProjectRecord = {
    ...seed.project,
    boards: seed.boards,
    pages: seed.pages,
    nodes: seed.nodes,
    edges: seed.edges,
  };

  await database.transaction('rw', projectWriteTables(database), async () => {
    const repo = repositoryFor(database);
    for (const summary of await repo.list()) {
      await repo.delete(summary.id);
    }
    await repo.save(seedRecord);
    await database.settings.put({
      key: 'lastActiveProjectId',
      value: seedRecord.id,
    });
  });

  store.getState().setProject(
    seed.project,
    seed.pages,
    seed.nodes,
    seed.edges,
    seed.boards
  );

  // Clear temporal history to prevent undoing into wiped state
  useProjectStore.temporal.getState().clear();
}

// ============================================================================
// 5. Binary Asset Store Helpers (IndexedDB 'assets' Table)
// ============================================================================

export function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid Data URL format');
  }
  const mimeType = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';

  let bytes: Uint8Array;
  if (isBase64) {
    if (typeof atob === 'function') {
      const bin = atob(payload);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
    } else {
      bytes = new Uint8Array(Buffer.from(payload, 'base64'));
    }
  } else {
    const decoded = decodeURIComponent(payload);
    bytes = new TextEncoder().encode(decoded);
  }

  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: mimeType }),
    mimeType,
  };
}

export async function blobToDataUrl(blob: Blob, fallbackMimeType?: string): Promise<string> {
  const mimeType = blob.type || fallbackMimeType || 'application/octet-stream';
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  let base64: string;
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(bytes).toString('base64');
  } else {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    base64 = btoa(binary);
  }

  return `data:${mimeType};base64,${base64}`;
}

export async function assetToDataUrl(asset: AssetRecord): Promise<string> {
  if (asset.dataUrl) {
    return asset.dataUrl;
  }
  if (asset.blob) {
    return blobToDataUrl(asset.blob, asset.mimeType);
  }
  throw new Error(`Asset ${asset.id} has neither blob nor dataUrl`);
}

let cloudAssets: CloudAssetStoreLike | null = null;

/** The part of the cloud asset store the routing needs (the full one lives in `src/cloud/cloudAssets.ts`). */
interface CloudAssetStoreLike {
  put(asset: AssetRecord): Promise<void>;
  get(projectId: string, assetId: string): Promise<AssetRecord | null>;
  list(projectId: string): Promise<AssetRecord[]>;
  remove(projectId: string, assetId: string): Promise<void>;
  removeProject(projectId: string): Promise<void>;
  projectIds(): Promise<string[]>;
  describe(projectId: string): Promise<Array<{ id: string; createdAt: number | null }>>;
}

/** The cloud file storage of cloud projects' images, null when there is no cloud. */
export const getCloudAssets = (): CloudAssetStoreLike | null => cloudAssets;

/** Installs (or with null removes) the cloud file storage that cloud projects' images go to (#321). */
export function registerCloudAssets(store: CloudAssetStoreLike | null): void {
  cloudAssets = store;
}

/**
 * Where a project's images live (#321, ADR-0010): cloud projects use cloud file storage, everything
 * else IndexedDB. This is the one place that decides; callers just save, read and delete assets.
 */
function isCloudProject(projectId: string): boolean {
  if (!cloudAssets) return false;
  if (cloudProjectIds.has(projectId)) return true;
  const state = useProjectStore.getState();
  return state.project.id === projectId && state.projectLocation.kind === 'cloud';
}

export async function saveAsset(
  asset: AssetRecord,
  database: CreativeNeuroDB = db
): Promise<string> {
  if (isCloudProject(asset.projectId)) {
    await cloudAssets!.put(asset);
  } else {
    await database.assets.put(asset);
  }
  return asset.id;
}

/** The id of the project open in this tab: what image readers use when they mean "the project I am looking at". */
export function openProjectId(): string {
  return useProjectStore.getState().project.id;
}

/** Reads one image of `projectId` (any project, open or not): cloud projects from cloud storage, the rest from IndexedDB. */
export async function getAsset(
  assetId: string,
  projectId: string,
  database: CreativeNeuroDB = db
): Promise<AssetRecord | undefined> {
  if (isCloudProject(projectId)) return (await cloudAssets!.get(projectId, assetId)) ?? undefined;
  return database.assets.get(assetId);
}

/** Deletes one image of `projectId`, routed by that project's location like `getAsset`. */
export async function deleteAsset(
  assetId: string,
  projectId: string,
  database: CreativeNeuroDB = db
): Promise<void> {
  if (isCloudProject(projectId)) return cloudAssets!.remove(projectId, assetId);
  await database.assets.delete(assetId);
}

/**
 * Copies images from project `fromProjectId` into `toProjectId` under new ids, across any two locations
 * (local or cloud). Returns old id -> new id; an id that cannot be read is left out of the map.
 */
export async function copyAssets(
  assetIds: Iterable<string>,
  fromProjectId: string,
  toProjectId: string,
  database: CreativeNeuroDB = db,
  newAssetId: () => string = () => `asset-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
): Promise<Map<string, string>> {
  const mapping = new Map<string, string>();
  for (const assetId of assetIds) {
    const asset = await getAsset(assetId, fromProjectId, database);
    if (!asset) continue;
    const copiedId = newAssetId();
    await saveAsset({ ...asset, id: copiedId, projectId: toProjectId, createdAt: Date.now() }, database);
    mapping.set(assetId, copiedId);
  }
  return mapping;
}

/**
 * Whether a project's images are in cloud storage. The in-memory knowledge (a cloud load, list or save in this
 * session) is not enough, so any project that is not stored locally counts too: a project missing from IndexedDB
 * is a cloud project (or its leftovers), and its folder is cleaned.
 */
async function imagesAreInCloud(projectId: string, database: CreativeNeuroDB): Promise<boolean> {
  if (!cloudAssets) return false;
  if (isCloudProject(projectId)) return true;
  return !(await database.projects.get(projectId));
}

/**
 * Deletes a project together with the image assets that belong to it. A cloud project's files go first and
 * the row after: when removing the files fails, the project stays and the delete can simply be retried.
 */
export async function deleteProjectWithAssets(
  projectId: string,
  database: CreativeNeuroDB = db
): Promise<void> {
  if (await imagesAreInCloud(projectId, database)) {
    await cloudAssets!.removeProject(projectId);
    await repositoryFor(database).delete(projectId);
    return;
  }
  await repositoryFor(database).delete(projectId);
  for (const asset of await getAssetsForProject(projectId, database)) {
    await deleteAsset(asset.id, projectId, database);
  }
}

export async function getAssetsForProject(
  projectId: string,
  database: CreativeNeuroDB = db
): Promise<AssetRecord[]> {
  if (isCloudProject(projectId)) return cloudAssets!.list(projectId);
  const all = await database.assets.toArray();
  return all.filter((a) => a.projectId === projectId);
}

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
import type {
  Project,
  Board,
  Page,
  NeuroNode,
  NeuroEdge,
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
export type { ProjectRecord } from '../store/slices/types.ts';
import type { ProjectRecord } from '../store/slices/types.ts';

export interface SettingRecord {
  key: string;
  value: unknown;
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

function createInMemoryTable<T extends object, K extends string>(
  primaryKey: string
): Table<T, K> {
  const store = new Map<K, T>();

  return {
    get: async (key: K) => {
      const val = store.get(key);
      return val ? structuredClone(val) : undefined;
    },
    put: async (item: T) => {
      const key = (item as Record<string, unknown>)[primaryKey] as K;
      store.set(key, structuredClone(item));
      return key;
    },
    add: async (item: T) => {
      const key = (item as Record<string, unknown>)[primaryKey] as K;
      store.set(key, structuredClone(item));
      return key;
    },
    delete: async (key: K) => {
      store.delete(key);
    },
    clear: async () => {
      store.clear();
    },
    count: async () => store.size,
    toArray: async () => Array.from(store.values()).map((v) => structuredClone(v)),
  } as unknown as Table<T, K>;
}

export class CreativeNeuroDB extends Dexie {
  projects!: Table<ProjectRecord, string>;
  settings!: Table<SettingRecord, string>;
  assets!: Table<AssetRecord, string>;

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

    if (!hasNativeIndexedDB()) {
      this.projects = createInMemoryTable<ProjectRecord, string>('id');
      this.settings = createInMemoryTable<SettingRecord, string>('key');
      this.assets = createInMemoryTable<AssetRecord, string>('id');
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

export function createIndexedDbProjectRepository(
  database: CreativeNeuroDB = db
): ProjectRepository {
  return {
    async load(projectId) {
      const raw = await database.projects.get(projectId);
      return raw ? validateAndSanitizeProjectRecord(raw) : null;
    },
    async save(record) {
      await database.projects.put(record);
    },
    async list() {
      const all = await database.projects.toArray();
      return all.map((p) => ({
        id: p.id,
        name: p.name,
        updatedAt: p.updatedAt,
        pageCount: p.pageIds?.length || Object.keys(p.pages || {}).length,
        locationKind: normalizeProjectLocation(p.location).kind,
      }));
    },
    async delete(projectId) {
      await database.projects.delete(projectId);
    },
  };
}

const repositories = new WeakMap<CreativeNeuroDB, ProjectRepository>();

/** The repository for a database, created once and reused. */
export function repositoryFor(database: CreativeNeuroDB = db): ProjectRepository {
  let repo = repositories.get(database);
  if (!repo) {
    repo = createIndexedDbProjectRepository(database);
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
  lastSavedSignature: string | null;
  unsubscribe: () => void;
}

const activeAutoSaveSessions = new Set<AutoSaveSession>();

/**
 * Computes a fast state signature to detect meaningful persistence changes.
 * Inspects project metadata, active page, viewport coordinates, element counts,
 * and active node positions.
 */
export function computeStateSignature(state: ReturnType<typeof useProjectStore.getState>): string {
  const activePage = state.pages[state.activePageId];
  const vp = activePage?.viewport;
  const vpKey = vp ? `${vp.x.toFixed(2)},${vp.y.toFixed(2)},${vp.zoom.toFixed(2)}` : 'none';

  let nodePosSummary = '';
  if (activePage && activePage.nodeIds) {
    const sample = activePage.nodeIds.slice(0, 50);
    nodePosSummary = sample
      .map((id) => {
        const n = state.nodes[id];
        return n ? `${id}:${n.position.x.toFixed(1)},${n.position.y.toFixed(1)}` : '';
      })
      .join('|');
  }

  const location = state.projectLocation;
  const locationKey = location?.kind === 'file' ? `file:${location.fileName}` : 'draft';

  return [
    state.project.id,
    state.project.updatedAt,
    locationKey,
    state.activePageId,
    vpKey,
    Object.keys(state.pages).length,
    Object.keys(state.nodes).length,
    Object.keys(state.edges).length,
    nodePosSummary,
  ].join(':');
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
    await database.transaction('rw', [database.projects, database.settings], async () => {
      await repositoryFor(database).save(projectRecord);
      await database.settings.put({
        key: 'lastActiveProjectId',
        value: projectRecord.id,
      });
    });
    return true;
  } catch (error) {
    console.error('[CreativeNeuroDB] Failed to save project to IndexedDB:', error);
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
 * Writes `state` immediately. The signature is recorded only after a successful write; a failed
 * write of the current project is re-scheduled so the next flush or debounce retries it.
 */
async function writeSessionNow(
  session: AutoSaveSession,
  state: StoreState,
  { skipIfUnchanged = false }: { skipIfUnchanged?: boolean } = {}
): Promise<void> {
  const signature = computeStateSignature(state);
  if (skipIfUnchanged && signature === session.lastSavedSignature) return;

  const saved = await saveProjectToDb(state, session.database);
  if (saved) {
    session.lastSavedSignature = signature;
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
    lastSavedSignature: null,
    unsubscribe: () => {},
  };
  activeAutoSaveSessions.add(session);

  const unsub = store.subscribe((currentState, previousState) => {
    // Skip if persistent entity references are identical
    if (
      currentState.project === previousState.project &&
      currentState.boards === previousState.boards &&
      currentState.pages === previousState.pages &&
      currentState.nodes === previousState.nodes &&
      currentState.edges === previousState.edges &&
      currentState.activePageId === previousState.activePageId &&
      currentState.projectLocation === previousState.projectLocation
    ) {
      return;
    }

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
      session.lastSavedSignature = computeStateSignature(store.getState());
    }
  }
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
 * Validates and sanitizes a raw project record from storage.
 * Returns null if the record is fundamentally corrupted.
 */
export function validateAndSanitizeProjectRecord(record: unknown): ProjectRecord | null {
  if (!record || typeof record !== 'object') {
    return null;
  }
  const r = record as Partial<ProjectRecord>;
  if (typeof r.id !== 'string' || !r.id) {
    return null;
  }

  // Check if pages is a valid dictionary object
  const isPagesValidObject =
    Boolean(r.pages) &&
    typeof r.pages === 'object' &&
    !Array.isArray(r.pages);

  if (!isPagesValidObject) {
    return null;
  }

  const sanitizedPages = r.pages as Record<string, Page>;
  const pageKeys = Object.keys(sanitizedPages);
  if (pageKeys.length === 0) {
    return null;
  }

  // Check and sanitize nodes and edges
  const isNodesValidObject =
    Boolean(r.nodes) &&
    typeof r.nodes === 'object' &&
    !Array.isArray(r.nodes);
  const sanitizedNodes = isNodesValidObject ? (r.nodes as Record<string, NeuroNode>) : {};

  // Sanitize text nodes to guarantee transparent background and border
  if (isNodesValidObject) {
    for (const node of Object.values(sanitizedNodes)) {
      if (node && node.type === 'text') {
        if (!node.data) node.data = { label: '', locked: false };
        const legacyLayoutMode = (node as any).layoutMode ?? (node.data as any).layoutMode;
        if (node.locked === undefined) {
          node.locked = legacyLayoutMode === 'fixed';
        }
        node.data.locked = Boolean(node.locked);
        if (
          !node.data.backgroundColor ||
          node.data.backgroundColor === '#ffffff' ||
          node.data.backgroundColor === '#f8fafc' ||
          node.data.backgroundColor === 'white' ||
          node.id === 'mm-note'
        ) {
          node.data.backgroundColor = 'transparent';
          node.data.borderColor = 'transparent';
          node.data.borderWidth = 0;
        }
      }
    }
  }

  const isEdgesValidObject =
    Boolean(r.edges) &&
    typeof r.edges === 'object' &&
    !Array.isArray(r.edges);
  const sanitizedEdges = isEdgesValidObject ? (r.edges as Record<string, NeuroEdge>) : {};

  const isBoardsValidObject =
    Boolean(r.boards) &&
    typeof r.boards === 'object' &&
    !Array.isArray(r.boards);
  const sanitizedBoards = isBoardsValidObject ? (r.boards as Record<string, Board>) : {};

  // Ensure pageIds is a valid string array with length > 0
  let pageIds = Array.isArray(r.pageIds)
    ? r.pageIds.filter((pid): pid is string => typeof pid === 'string')
    : [];
  if (pageIds.length === 0) {
    pageIds = pageKeys;
  }

  // Ensure activePageId points to an existing page
  let activePageId = r.activePageId;
  if (!activePageId || !sanitizedPages[activePageId]) {
    activePageId = pageIds[0] || pageKeys[0];
  }

  const rawName = typeof r.name === 'string' ? r.name : 'Untitled Project';
  const name =
    rawName === 'Creative-Neuro Showcase' ||
    rawName.startsWith('Creative-Neuro') ||
    r.id === 'proj-creative-neuro-demo'
      ? 'Demo'
      : rawName;

  return {
    id: r.id,
    name,
    description: typeof r.description === 'string' ? r.description : '',
    version: typeof r.version === 'string' ? r.version : '1.0.0',
    activePageId,
    pageIds,
    activeBoardId: typeof r.activeBoardId === 'string' ? r.activeBoardId : 'board-1',
    boardIds: Array.isArray(r.boardIds) && r.boardIds.length > 0 ? r.boardIds : ['board-1'],
    boards: sanitizedBoards,
    pages: sanitizedPages,
    nodes: sanitizedNodes,
    edges: sanitizedEdges,
    location: normalizeProjectLocation(r.location),
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
  };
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

  await database.transaction('rw', [database.projects, database.settings], async () => {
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
  if ((await repositoryFor(database).list()).length === 0) {
    console.log('[CreativeNeuroDB] First launch detected. Seeding interactive demo project...');
    await seedDatabase(database);
  }
}

export async function loadActiveProject(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db
): Promise<ProjectRecord | null> {
  try {
    const lastActiveSetting = await database.settings.get('lastActiveProjectId');
    const projectId = lastActiveSetting?.value as string | undefined;

    const repo = repositoryFor(database);
    let record = projectId ? await repo.load(projectId) : null;

    if (!record) {
      for (const summary of await repo.list()) {
        record = await repo.load(summary.id);
        if (record) break;
      }
    }

    if (!record) {
      console.warn('[CreativeNeuroDB] No valid project record found. Falling back to seed database.');
      record = await seedDatabase(database);
    }

    if (record) {
      store.getState().setProject(
        record,
        record.pages,
        record.nodes,
        record.edges,
        record.boards
      );
      return record;
    }

    return null;
  } catch (error) {
    console.warn('[CreativeNeuroDB] Error in loadActiveProject, recovering with in-memory seed:', error);
    const fallbackSeed = createSeedProject();
    const seedRecord: ProjectRecord = {
      ...fallbackSeed.project,
      boards: fallbackSeed.boards,
      pages: fallbackSeed.pages,
      nodes: fallbackSeed.nodes,
      edges: fallbackSeed.edges,
    };
    store.getState().setProject(
      seedRecord,
      seedRecord.pages,
      seedRecord.nodes,
      seedRecord.edges,
      seedRecord.boards
    );
    return seedRecord;
  }
}

export async function initializeDatabase(
  store: typeof useProjectStore = useProjectStore,
  database: CreativeNeuroDB = db
): Promise<ProjectRecord | null> {
  try {
    const projectCount = (await repositoryFor(database).list()).length;

    if (projectCount === 0) {
      console.log('[CreativeNeuroDB] First launch detected. Seeding interactive demo project...');
      await seedDatabase(database);
    }

    const loadedProject = await loadActiveProject(store, database);

    // Initialize 500ms auto-save listener
    setupAutoSave(store, database, 500);

    return loadedProject;
  } catch (error) {
    console.warn(
      '[CreativeNeuroDB] IndexedDB access restricted or error thrown. Operating with in-memory seed.',
      error
    );
    const fallbackSeed = createSeedProject();
    store.getState().setProject(
      fallbackSeed.project,
      fallbackSeed.pages,
      fallbackSeed.nodes,
      fallbackSeed.edges,
      fallbackSeed.boards
    );
    return null;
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

  await database.transaction('rw', [database.projects, database.settings], async () => {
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

export async function saveAsset(
  asset: AssetRecord,
  database: CreativeNeuroDB = db
): Promise<string> {
  await database.assets.put(asset);
  return asset.id;
}

export async function getAsset(
  assetId: string,
  database: CreativeNeuroDB = db
): Promise<AssetRecord | undefined> {
  return database.assets.get(assetId);
}

export async function deleteAsset(
  assetId: string,
  database: CreativeNeuroDB = db
): Promise<void> {
  await database.assets.delete(assetId);
}

/** Deletes a project together with the image assets that belong to it. */
export async function deleteProjectWithAssets(
  projectId: string,
  database: CreativeNeuroDB = db
): Promise<void> {
  await repositoryFor(database).delete(projectId);
  for (const asset of await getAssetsForProject(projectId, database)) {
    await deleteAsset(asset.id, database);
  }
}

export async function getAssetsForProject(
  projectId: string,
  database: CreativeNeuroDB = db
): Promise<AssetRecord[]> {
  const all = await database.assets.toArray();
  return all.filter((a) => a.projectId === projectId);
}

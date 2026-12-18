/**
 * Projects in browser tabs (#135, ADR-0008).
 *
 * - The tab's project is addressed by `?project=<id>`.
 * - The same project may be open and editable in several tabs. Only the focused tab receives input:
 *   a tab saves and announces its pending edits when it loses focus, and reloads the latest copy
 *   when it gains focus after another tab saved the project. Nothing changed → no reload (undo kept).
 * - While another tab holds newer changes, this tab's auto-save is paused, so a stale copy is never
 *   written over them.
 * - A cloud project the cloud changed meanwhile (another device, an external AI) is reloaded the same
 *   way when the tab gains focus (#325). Unsynced local edits meeting a newer cloud version are saved as
 *   a Conflict copy instead; this tab then shows the cloud version and tells the user.
 * - While the page is visible, an open cloud project is checked every `CLOUD_POLL_INTERVAL_MS` (#331): only its
 *   version number is read, and the same reload / Conflict copy path as above runs when it changed.
 * - Each tab holds a shared Web Lock on its project. Shared locks never block; they only tell which
 *   tabs have which project open (`isOpenElsewhere`).
 *
 * Browser APIs (locks, BroadcastChannel, URL, focus) are injected through `ProjectTabsEnv`.
 */

import { lazySingleton, useControllerStatus } from './lazySingleton.ts';
import { observableValue } from '../utils/observableValue.ts';
import { notify } from './notify.ts';
import { linkNotice } from './cloudLinks.ts';
import { conflictNotice } from './conflictNotice.ts';
import { CLOUD_POLL_INTERVAL_MS, getCloudSync, type ConflictResolution } from '../cloud/cloudSync.ts';
import type { BoundProjectStore } from '../store/projectStore.ts';
import type { ProjectRecord } from '../store/slices/types.ts';
import {
  deleteProjectWithAssets,
  flushAutoSave,
  flushPendingAutoSaves,
  hasPendingAutoSave,
  markAutoSaveSynced,
  onProjectChange,
  repositoryFor,
  setupAutoSave,
  type CreativeNeuroDB,
} from '../db/index.ts';
import { messages } from '../i18n/index.ts';

// ---------------------------------------------------------------------------
// Environment (browser boundary)
// ---------------------------------------------------------------------------

export interface LockManagerLike {
  request(
    name: string,
    options: { mode?: 'shared' | 'exclusive'; ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | void
  ): Promise<unknown>;
  query(): Promise<{ held?: Array<{ name?: string }> }>;
}

export interface TabChannel {
  postMessage(data: unknown): void;
  onMessage(listener: (data: unknown) => void): void;
}

/** The browser pieces of the live cloud check (#331); absent = no live check (older tests, no DOM). */
export interface LivePollingEnv {
  isVisible(): boolean;
  onVisibilityChange(listener: () => void): () => void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface ProjectTabsEnv {
  locks: LockManagerLike;
  channel: TabChannel;
  getUrl(): URL;
  replaceUrl(url: URL): void;
  hasFocus(): boolean;
  onFocusChange(listener: (focused: boolean) => void): void;
  notify(message: string): void;
  livePolling?: LivePollingEnv;
}

export type ProjectTabStatus =
  | { kind: 'loading' }
  | { kind: 'editing'; projectId: string }
  /** This tab's project was deleted here (#172): nothing is saved until another one is opened. */
  | { kind: 'no-project' };

export type DeleteProjectResult = 'deleted' | 'deleted-open';

export type OpenProjectResult = { status: 'editing'; projectId: string } | { status: 'not-found' };

export interface ProjectTabs {
  /** Opens the URL's project, or the default project when the URL names none. */
  openInitialProject(): Promise<OpenProjectResult>;
  /** Replaces this tab's project. */
  openProject(projectId: string): Promise<OpenProjectResult>;
  createProject(name: string): Promise<string>;
  /** A new project whose master copy is in the cloud (#320); saved there before this resolves. */
  createCloudProject(name: string): Promise<string>;
  /**
   * Deletes a project with its images. Deleting the one open here (#172) first stops this tab's
   * auto-save, so it is never written back; the tab then has no project until one is opened.
   */
  deleteProject(projectId: string): Promise<DeleteProjectResult>;
  /** Whether another tab has this project open. */
  isOpenElsewhere(projectId: string): Promise<boolean>;
  /** Whether any other tab of this app has a project open. */
  otherTabsOpen(): Promise<boolean>;
  getStatus(): ProjectTabStatus;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

const LOCK_PREFIX = 'creative-neuro:project:';
export const projectLockName = (projectId: string): string => `${LOCK_PREFIX}${projectId}`;

type TabMessage =
  | { type: 'project-saving'; projectId: string }
  | { type: 'project-saved'; projectId: string }
  | { type: 'project-deleted'; projectId: string };

/** How long a focused tab waits for a save another tab announced before reloading anyway. */
const ANNOUNCED_SAVE_TIMEOUT_MS = 1500;

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

export function createProjectTabs(
  store: BoundProjectStore,
  database: CreativeNeuroDB,
  env: ProjectTabsEnv
): ProjectTabs {
  const repo = repositoryFor(database);
  const status = observableValue<ProjectTabStatus>({ kind: 'loading' });
  let owned: { projectId: string; release: () => void } | null = null;
  let stopAutoSave: (() => void) | null = null;
  /** True while this controller itself replaces the store's project. */
  let replacing = false;
  /** What other tabs did to this tab's project since it was last loaded here. */
  let elsewhere = { changed: false, deleted: false, saving: false };
  let reloadOnSaved: ReturnType<typeof setTimeout> | null = null;

  const setStatus = status.set;

  /** Registers this tab as having `projectId` open; resolves to the release function. */
  const register = (projectId: string): Promise<() => void> =>
    new Promise((resolve, reject) => {
      env.locks
        .request(
          projectLockName(projectId),
          { mode: 'shared' },
          () => new Promise<void>((release) => resolve(release))
        )
        .catch(reject);
    });

  const startAutoSave = () => {
    stopAutoSave ??= setupAutoSave(store, database);
  };
  const pauseAutoSave = () => {
    stopAutoSave?.();
    stopAutoSave = null;
  };

  const own = (projectId: string, release: () => void) => {
    const previous = owned;
    owned = { projectId, release };
    if (previous && previous.projectId !== projectId) previous.release();
    elsewhere = { changed: false, deleted: false, saving: false };
    const url = env.getUrl();
    url.searchParams.set('project', projectId);
    url.searchParams.set('page', store.getState().activePageId);
    env.replaceUrl(url);
    startAutoSave();
    setStatus({ kind: 'editing', projectId });
  };

  const replaceStoreProject = (change: () => void) => {
    replacing = true;
    try {
      change();
    } finally {
      replacing = false;
    }
  };

  const showRecord = (record: ProjectRecord) => {
    replaceStoreProject(() => store.getState().setProject(record));
    // Loaded from storage unchanged: don't write it back. That would bounce between tabs, and
    // `updatedAt` must mean last use, not last open (#139).
    markAutoSaveSynced(store, database);
  };

  const openRecord = async (record: ProjectRecord): Promise<OpenProjectResult> => {
    const release = await register(record.id);
    showRecord(record);
    own(record.id, release);
    return { status: 'editing', projectId: record.id };
  };

  const createProject = async (name: string): Promise<string> => {
    let projectId = '';
    replaceStoreProject(() => {
      projectId = store.getState().createProject(name);
    });
    own(projectId, await register(projectId));
    return projectId;
  };

  const createCloudProject = async (name: string): Promise<string> => {
    let projectId = '';
    replaceStoreProject(() => {
      projectId = store.getState().createProject(name);
      store.getState().setProjectLocation({ kind: 'cloud' });
    });
    own(projectId, await register(projectId));
    // Written now, not after the debounce: a reload right after creating must still find it.
    await flushAutoSave(store, database);
    return projectId;
  };

  const openDefaultProject = async (): Promise<OpenProjectResult> => {
    const lastActive = (await database.settings.get('lastActiveProjectId'))?.value;
    const byRecency = (await repo.list()).sort((a, b) => b.updatedAt - a.updatedAt);
    const candidates = [
      ...(typeof lastActive === 'string' ? [lastActive] : []),
      ...byRecency.map((summary) => summary.id),
    ];
    for (const projectId of new Set(candidates)) {
      const record = await repo.load(projectId);
      if (record) return openRecord(record);
    }
    return { status: 'editing', projectId: await createProject('untitled') };
  };

  /** Brings this tab up to date with what other tabs did to its project. */
  const catchUp = async () => {
    if (reloadOnSaved) clearTimeout(reloadOnSaved);
    reloadOnSaved = null;
    if (!owned) return;
    if (!elsewhere.changed && !elsewhere.deleted) {
      // Nothing to load: an announced save may never have finished (that tab crashed). Make sure
      // this tab saves again, or its edits would silently stop being saved (#168).
      elsewhere.saving = false;
      startAutoSave();
      await reloadIfCloudIsNewer();
      return;
    }
    const record = elsewhere.deleted ? null : await repo.load(owned.projectId);
    if (record) {
      showRecord(record);
      elsewhere = { changed: false, deleted: false, saving: false };
      startAutoSave();
      return;
    }
    env.notify(messages().files.deletedElsewhere);
    await openDefaultProject();
  };

  /** A cloud project another device changed: show the newer version (Undo cleared); nothing changed → nothing reloads. */
  const reloadIfCloudIsNewer = async () => {
    const sync = getCloudSync();
    const projectId = owned?.projectId;
    if (!sync || !projectId || store.getState().projectLocation.kind !== 'cloud') return;
    if (hasPendingAutoSave(store, database)) return; // this tab's own newest edit is not in the cache yet
    const record = await sync.refreshFromCloud(projectId);
    if (!record || owned?.projectId !== projectId || hasPendingAutoSave(store, database)) return;
    showRecord(record);
  };

  /** One live check (#331): the version number only; the project is downloaded (by the focus path) just when it changed. */
  let checking = false;
  const checkCloudVersion = async () => {
    const sync = getCloudSync();
    const projectId = owned?.projectId;
    if (checking || !sync || !projectId || store.getState().projectLocation.kind !== 'cloud') return;
    checking = true;
    try {
      if (!(await sync.hasCloudChange(projectId)) || owned?.projectId !== projectId) return;
      await reloadIfCloudIsNewer();
    } catch {
      // A failed check is just a missed beat; the next one tries again.
    } finally {
      checking = false;
    }
  };
  let pollHandle: unknown = null;
  const syncPolling = () => {
    const live = env.livePolling;
    if (!live) return;
    const shouldRun = live.isVisible();
    if (shouldRun && pollHandle === null) pollHandle = live.setInterval(() => void checkCloudVersion(), CLOUD_POLL_INTERVAL_MS);
    else if (!shouldRun && pollHandle !== null) {
      live.clearInterval(pollHandle);
      pollHandle = null;
    }
  };
  syncPolling();
  const unsubscribeVisibility = env.livePolling?.onVisibilityChange(syncPolling);

  /** Unsynced edits became a Conflict copy: tell the user, and bring this tab's project in line. */
  const onConflictResolved = async (resolution: ConflictResolution) => {
    conflictNotice.set(resolution);
    if (owned?.projectId !== resolution.originalId) return;
    pauseAutoSave(); // this tab's copy of the project is out of date: never write it back
    if (resolution.reason === 'newer-cloud') {
      const record = await repo.load(resolution.originalId);
      if (record) showRecord(record);
      elsewhere = { changed: false, deleted: false, saving: false };
      startAutoSave();
      // Other tabs of this browser that show the project catch up when they gain focus.
      env.channel.postMessage({ type: 'project-saved', projectId: resolution.originalId } satisfies TabMessage);
      return;
    }
    // The project is gone from the cloud: this tab carries on with the copy that holds its edits.
    const copy = await repo.load(resolution.copyId);
    if (copy) await openRecord(copy);
  };
  const unsubscribeConflicts = getCloudSync()?.onConflictResolved((r) => void onConflictResolved(r));

  /** The open cloud project was deleted on another device: stop editing it (nothing may recreate it), like "deleted elsewhere". */
  const onProjectGone = async (projectId: string) => {
    if (owned?.projectId !== projectId) return;
    pauseAutoSave();
    env.notify(messages().files.deletedElsewhere);
    await openDefaultProject();
  };
  const unsubscribeGone = getCloudSync()?.onProjectGone((id) => void onProjectGone(id));

  const onFocus = () => {
    if (elsewhere.saving) {
      // The other tab is still writing what it just announced: reload once it lands.
      reloadOnSaved = setTimeout(() => void catchUp(), ANNOUNCED_SAVE_TIMEOUT_MS);
      return;
    }
    void catchUp();
  };

  const onBlur = () => {
    if (!owned || !hasPendingAutoSave(store, database)) return;
    const message: TabMessage = { type: 'project-saving', projectId: owned.projectId };
    env.channel.postMessage(message);
    flushPendingAutoSaves();
  };

  env.onFocusChange((focused) => (focused ? onFocus() : onBlur()));

  env.channel.onMessage((data) => {
    const message = data as Partial<TabMessage> | null;
    if (!owned || message?.projectId !== owned.projectId) return;
    if (message.type === 'project-saving') {
      elsewhere.saving = true;
      // A background tab's pending change (e.g. a resize) must not land after the newer save the
      // other tab is writing (#157). The focused tab keeps saving: its edits are the newest.
      if (!env.hasFocus()) pauseAutoSave();
      return;
    }
    if (message.type === 'project-saved' || message.type === 'project-deleted') {
      elsewhere.saving = false;
      if (message.type === 'project-saved') elsewhere.changed = true;
      else elsewhere.deleted = true;
      pauseAutoSave();
      if (env.hasFocus() || reloadOnSaved) void catchUp();
    }
  });

  // Tell other tabs about every project this tab saves or deletes.
  const unsubscribeChanges = onProjectChange(database, ({ kind, projectId }) => {
    const message: TabMessage =
      kind === 'saved' ? { type: 'project-saved', projectId } : { type: 'project-deleted', projectId };
    env.channel.postMessage(message);
  });

  // A project loaded into the store some other way (Import, reset to demo) is this tab's project
  // now: move the registration and the URL with it so a reload reopens what the tab shows.
  const adoptStoreProject = async (projectId: string) => {
    const release = await register(projectId);
    if (store.getState().project.id !== projectId) {
      release();
      return;
    }
    own(projectId, release);
  };

  const unsubscribeStore = store.subscribe((current, previous) => {
    if (replacing || status.get().kind === 'loading') return;
    if (owned && current.activePageId !== previous.activePageId) {
      const url = env.getUrl();
      url.searchParams.set('page', current.activePageId);
      env.replaceUrl(url);
    }
    const projectId = current.project.id;
    if (projectId === previous.project.id || projectId === owned?.projectId) return;
    void adoptStoreProject(projectId);
  });

  return {
    async openInitialProject() {
      const params = env.getUrl().searchParams;
      const requested = params.get('project');
      const record = requested ? await repo.load(requested) : null;
      if (!record) {
        // Missing and not-yours look the same (#322).
        if (requested) linkNotice.set({ kind: 'project-unavailable' });
        return openDefaultProject();
      }
      const result = await openRecord(record);
      const page = params.get('page');
      if (page) {
        if (store.getState().pages[page]) store.getState().setActivePage(page);
        else {
          store.getState().setActivePage(store.getState().project.pageIds[0]);
          linkNotice.set({ kind: 'page-missing' });
        }
      }
      return result;
    },

    async openProject(projectId) {
      if (owned?.projectId === projectId) return { status: 'editing', projectId };
      const record = await repo.load(projectId);
      return record ? openRecord(record) : { status: 'not-found' };
    },

    createProject,
    createCloudProject,

    async deleteProject(projectId) {
      const isOpenHere = owned?.projectId === projectId;
      if (isOpenHere) {
        pauseAutoSave();
        owned!.release();
        owned = null;
        elsewhere = { changed: false, deleted: false, saving: false };
        const url = env.getUrl();
        url.searchParams.delete('project');
        url.searchParams.delete('page');
        env.replaceUrl(url);
        setStatus({ kind: 'no-project' });
      }
      await deleteProjectWithAssets(projectId, database);
      await store.getState().refreshAvailableProjects();
      return isOpenHere ? 'deleted-open' : 'deleted';
    },

    async isOpenElsewhere(projectId) {
      const snapshot = await env.locks.query();
      const holders = (snapshot.held ?? []).filter(
        (lock) => lock.name === projectLockName(projectId)
      ).length;
      return holders - (owned?.projectId === projectId ? 1 : 0) > 0;
    },

    async otherTabsOpen() {
      const snapshot = await env.locks.query();
      const tabs = (snapshot.held ?? []).filter((lock) => lock.name?.startsWith(LOCK_PREFIX)).length;
      return tabs - (owned ? 1 : 0) > 0;
    },

    getStatus: status.get,
    subscribe: status.subscribe,

    dispose() {
      unsubscribeStore();
      unsubscribeChanges();
      unsubscribeConflicts?.();
      unsubscribeGone?.();
      unsubscribeVisibility?.();
      if (pollHandle !== null) env.livePolling?.clearInterval(pollHandle);
      pollHandle = null;
      if (reloadOnSaved) clearTimeout(reloadOnSaved);
      pauseAutoSave();
      owned?.release();
      owned = null;
    },
  };
}

// ---------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------

/** Single-tab stand-in when the Web Locks API is unavailable. */
function createInMemoryLocks(): LockManagerLike {
  const held: Array<{ name: string }> = [];
  return {
    async request(name, _options, callback) {
      const entry = { name };
      held.push(entry);
      try {
        return await callback(entry);
      } finally {
        held.splice(held.indexOf(entry), 1);
      }
    },
    async query() {
      return { held: [...held] };
    },
  };
}

export function createBrowserProjectTabsEnv(): ProjectTabsEnv {
  const channel: TabChannel =
    typeof BroadcastChannel === 'function'
      ? (() => {
          const bc = new BroadcastChannel('creative-neuro-tabs');
          return {
            postMessage: (data: unknown) => bc.postMessage(data),
            onMessage: (listener: (data: unknown) => void) =>
              bc.addEventListener('message', (event) => listener(event.data)),
          };
        })()
      : { postMessage: () => {}, onMessage: () => {} };

  return {
    locks: (navigator.locks as unknown as LockManagerLike | undefined) ?? createInMemoryLocks(),
    channel,
    getUrl: () => new URL(window.location.href),
    replaceUrl: (url) => window.history.replaceState(window.history.state, '', url),
    hasFocus: () => document.hasFocus(),
    // Switching tabs fires visibilitychange everywhere; focus/blur also covers windows side by side.
    // Repeats are harmless: reloading needs a change elsewhere, saving needs a pending edit.
    onFocusChange: (listener) => {
      window.addEventListener('focus', () => listener(true));
      window.addEventListener('blur', () => listener(false));
      document.addEventListener('visibilitychange', () => listener(document.visibilityState === 'visible'));
    },
    notify,
    livePolling: {
      isVisible: () => document.visibilityState === 'visible',
      onVisibilityChange: (listener) => {
        document.addEventListener('visibilitychange', listener);
        return () => document.removeEventListener('visibilitychange', listener);
      },
      // E2E / dev builds count every live check on `window`, so a test can wait for "N checks ran" instead of a fixed time.
      setInterval: (fn, ms) =>
        window.setInterval(
          import.meta.env.DEV || import.meta.env.MODE === 'e2e'
            ? () => {
                const w = window as unknown as { __CREATIVE_NEURO_POLL_TICKS__?: number };
                w.__CREATIVE_NEURO_POLL_TICKS__ = (w.__CREATIVE_NEURO_POLL_TICKS__ ?? 0) + 1;
                fn();
              }
            : fn,
          ms,
        ),
      clearInterval: (handle) => window.clearInterval(handle as number),
    },
  };
}

const browserTabs = lazySingleton(async (): Promise<ProjectTabs> => {
  const [{ useProjectStore }, { db }] = await Promise.all([
    import('../store/projectStore.ts'),
    import('../db/index.ts'),
  ]);
  return createProjectTabs(useProjectStore, db, createBrowserProjectTabsEnv());
});

/** The tab controller for this browser tab. Created once, on first use. */
export const getProjectTabs = (): Promise<ProjectTabs> => browserTabs.get();

/** React binding for this tab's status; `loading` until the controller exists. */
export const useProjectTabStatus = (): ProjectTabStatus =>
  useControllerStatus<ProjectTabStatus>(browserTabs, { kind: 'loading' });

/**
 * Before a destructive action on a project another tab has open, asks the user to confirm.
 * Resolves to whether to go ahead (always true when no other tab has it open).
 */
export async function confirmIfOpenElsewhere(projectId: string, question: string): Promise<boolean> {
  const tabs = await getProjectTabs();
  if (!(await tabs.isOpenElsewhere(projectId))) return true;
  return window.confirm(question);
}

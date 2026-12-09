/**
 * One project per browser tab (#135).
 *
 * - The tab's project is addressed by `?project=<id>`.
 * - A Web Lock per project makes it editable in only one tab; a tab whose URL names a project
 *   held elsewhere is `blocked` and takes over when the other tab lets go.
 * - Auto-save starts only once this tab owns its project, so a blocked tab can never write.
 *
 * Browser APIs (locks, BroadcastChannel, URL, focus) are injected through `ProjectTabsEnv`.
 */

import { lazySingleton, useControllerStatus } from './lazySingleton.ts';
import { notify } from './notify.ts';
import type { BoundProjectStore } from '../store/projectStore.ts';
import type { ProjectRecord } from '../store/slices/types.ts';
import {
  markAutoSaveSynced,
  repositoryFor,
  setupAutoSave,
  type CreativeNeuroDB,
} from '../db/index.ts';

// ---------------------------------------------------------------------------
// Environment (browser boundary)
// ---------------------------------------------------------------------------

export interface LockManagerLike {
  request(
    name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<void> | void
  ): Promise<unknown>;
  query(): Promise<{ held?: Array<{ name?: string }> }>;
}

export interface TabChannel {
  postMessage(data: unknown): void;
  onMessage(listener: (data: unknown) => void): void;
}

export interface ProjectTabsEnv {
  locks: LockManagerLike;
  channel: TabChannel;
  getUrl(): URL;
  replaceUrl(url: URL): void;
  focusWindow(): void;
}

export type ProjectTabStatus =
  | { kind: 'loading' }
  | { kind: 'editing'; projectId: string }
  | { kind: 'blocked'; projectId: string; projectName: string };

export type OpenProjectResult =
  | { status: 'editing'; projectId: string }
  | { status: 'open-elsewhere' }
  | { status: 'not-found' }
  | { status: 'cancelled' };

export interface ProjectTabs {
  /** Opens the URL's project, or the default project when the URL names none. */
  openInitialProject(): Promise<OpenProjectResult>;
  /** Replaces this tab's project, unless another tab is editing it. */
  openProject(projectId: string): Promise<OpenProjectResult>;
  createProject(name: string): Promise<string>;
  isOpenElsewhere(projectId: string): Promise<boolean>;
  /** Asks the tab editing `projectId` to come to the front. */
  requestFocus(projectId: string): void;
  getStatus(): ProjectTabStatus;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

const LOCK_PREFIX = 'creative-neuro:project:';
export const projectLockName = (projectId: string): string => `${LOCK_PREFIX}${projectId}`;

const FOCUS_MESSAGE = 'focus-project';

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

export function createProjectTabs(
  store: BoundProjectStore,
  database: CreativeNeuroDB,
  env: ProjectTabsEnv
): ProjectTabs {
  const repo = repositoryFor(database);
  const listeners = new Set<() => void>();
  let status: ProjectTabStatus = { kind: 'loading' };
  let owned: { projectId: string; release: () => void } | null = null;
  let waiting: AbortController | null = null;
  let stopAutoSave: (() => void) | null = null;
  /** True while this controller itself replaces the store's project. */
  let replacing = false;

  const setStatus = (next: ProjectTabStatus) => {
    status = next;
    listeners.forEach((listener) => listener());
  };

  /** Resolves to a release function once the lock is held, or null when it is taken. */
  const acquire = (projectId: string, signal?: AbortSignal): Promise<(() => void) | null> =>
    new Promise((resolve, reject) => {
      const options = signal ? { signal } : { ifAvailable: true };
      env.locks
        .request(projectLockName(projectId), options, (lock) => {
          if (!lock) {
            resolve(null);
            return undefined;
          }
          return new Promise<void>((release) => resolve(release));
        })
        .catch(reject);
    });

  const cancelWaiting = () => {
    waiting?.abort();
    waiting = null;
  };

  const own = (projectId: string, release: () => void) => {
    const previous = owned;
    owned = { projectId, release };
    if (previous && previous.projectId !== projectId) previous.release();
    const url = env.getUrl();
    url.searchParams.set('project', projectId);
    env.replaceUrl(url);
    if (!stopAutoSave) stopAutoSave = setupAutoSave(store, database);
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
  };

  const openOwned = (record: ProjectRecord, release: () => void): OpenProjectResult => {
    showRecord(record);
    // Loaded from storage unchanged: don't write it back (keeps `updatedAt` = last edit, #139).
    markAutoSaveSynced(store, database);
    own(record.id, release);
    return { status: 'editing', projectId: record.id };
  };

  const heldElsewhere = async (): Promise<Set<string>> => {
    const snapshot = await env.locks.query();
    const names = new Set((snapshot.held ?? []).map((lock) => lock.name ?? ''));
    if (owned) names.delete(projectLockName(owned.projectId));
    return names;
  };

  const createProject = async (name: string): Promise<string> => {
    cancelWaiting();
    let projectId = '';
    replaceStoreProject(() => {
      projectId = store.getState().createProject(name);
    });
    const release = await acquire(projectId);
    own(projectId, release ?? (() => {}));
    return projectId;
  };

  const openDefaultProject = async (): Promise<OpenProjectResult> => {
    const taken = await heldElsewhere();
    const lastActive = (await database.settings.get('lastActiveProjectId'))?.value;
    const byRecency = (await repo.list()).sort((a, b) => b.updatedAt - a.updatedAt);
    const candidates = [
      ...(typeof lastActive === 'string' ? [lastActive] : []),
      ...byRecency.map((summary) => summary.id),
    ];
    for (const projectId of new Set(candidates)) {
      if (taken.has(projectLockName(projectId))) continue;
      const record = await repo.load(projectId);
      if (!record) continue;
      const release = await acquire(projectId);
      if (release) return openOwned(record, release);
    }
    return { status: 'editing', projectId: await createProject('untitled') };
  };

  const waitForProject = async (record: ProjectRecord): Promise<OpenProjectResult> => {
    setStatus({ kind: 'blocked', projectId: record.id, projectName: record.name });
    waiting = new AbortController();
    try {
      const release = await acquire(record.id, waiting.signal);
      waiting = null;
      if (!release) return { status: 'cancelled' };
      // The other tab saved before letting go: reload instead of showing a stale copy.
      return openOwned((await repo.load(record.id)) ?? record, release);
    } catch (error) {
      if (isAbortError(error)) return { status: 'cancelled' };
      throw error;
    }
  };

  // A project loaded into the store some other way (Import, reset to demo) belongs to this tab now:
  // move the lock and the URL with it so a reload reopens what the tab shows.
  const adoptStoreProject = async (projectId: string) => {
    const release = await acquire(projectId);
    if (store.getState().project.id !== projectId) {
      release?.();
      return;
    }
    if (!release) {
      console.warn(`[ProjectTabs] "${projectId}" is also open in another tab.`);
    }
    own(projectId, release ?? (() => {}));
  };

  const unsubscribeStore = store.subscribe((current, previous) => {
    if (replacing || status.kind !== 'editing') return;
    const projectId = current.project.id;
    if (projectId === previous.project.id || projectId === owned?.projectId) return;
    void adoptStoreProject(projectId);
  });

  env.channel.onMessage((data) => {
    const message = data as { type?: string; projectId?: string } | null;
    if (message?.type === FOCUS_MESSAGE && owned && message.projectId === owned.projectId) {
      env.focusWindow();
    }
  });

  return {
    async openInitialProject() {
      const requested = env.getUrl().searchParams.get('project');
      const record = requested ? await repo.load(requested) : null;
      if (!record) return openDefaultProject();

      const release = await acquire(record.id);
      return release ? openOwned(record, release) : waitForProject(record);
    },

    async openProject(projectId) {
      if (owned?.projectId === projectId) return { status: 'editing', projectId };
      const record = await repo.load(projectId);
      if (!record) return { status: 'not-found' };
      const release = await acquire(projectId);
      if (!release) return { status: 'open-elsewhere' };
      cancelWaiting();
      return openOwned(record, release);
    },

    createProject,

    async isOpenElsewhere(projectId) {
      return (await heldElsewhere()).has(projectLockName(projectId));
    },

    requestFocus(projectId) {
      env.channel.postMessage({ type: FOCUS_MESSAGE, projectId });
    },

    getStatus: () => status,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    dispose() {
      unsubscribeStore();
      cancelWaiting();
      stopAutoSave?.();
      stopAutoSave = null;
      owned?.release();
      owned = null;
    },
  };
}

// ---------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------

/** Single-tab stand-in when the Web Locks API is unavailable: locks are only tracked in memory. */
function createInMemoryLocks(): LockManagerLike {
  const held = new Set<string>();
  return {
    async request(name, _options, callback) {
      if (held.has(name)) return callback(null);
      held.add(name);
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
      }
    },
    async query() {
      return { held: [...held].map((name) => ({ name })) };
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
    focusWindow: () => window.focus(),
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
 * Runs `action` unless the project is open in another tab, where it would be undone by that tab's
 * auto-save; then `refusal` is shown instead. Resolves to whether the action ran.
 */
export async function unlessOpenElsewhere(
  projectId: string,
  refusal: string,
  action: () => unknown
): Promise<boolean> {
  const tabs = await getProjectTabs();
  if (await tabs.isOpenElsewhere(projectId)) {
    notify(refusal);
    return false;
  }
  await action();
  return true;
}

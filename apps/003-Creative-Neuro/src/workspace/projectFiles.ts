/**
 * Local `.neuro.json` files as the project's master copy (#136, ADR-0007).
 *
 * - ⌘S: a draft asks where to save (File System Access API) and becomes a `file` project;
 *   a file project is written immediately.
 * - File projects are written back automatically ~2 s after editing stops, and immediately when
 *   switching projects or hiding the page. IndexedDB keeps auto-saving as the cache.
 * - ⌘O opens a local file in this tab; a newer IndexedDB copy wins and is written back.
 * - Without the API, ⌘S downloads the file and ⌘O imports the chosen file as a draft.
 *
 * Pickers, downloads and notifications are injected through `ProjectFilesEnv`.
 */

import { lazySingleton, useControllerStatus } from './lazySingleton.ts';
import { observableValue } from '../utils/observableValue.ts';
import { notify } from './notify.ts';
import type { BoundProjectStore } from '../store/projectStore.ts';
import type { ProjectDetails, ProjectRecord } from '../types/projectRecord.ts';
import {
  flushAutoSave,
  repositoryFor,
  validateAndSanitizeProjectRecord,
  type CreativeNeuroDB,
} from '../db/index.ts';
import {
  downloadTextFile,
  exportProjectAsJsonWithAssets,
  importProjectFromJson,
  restoreAssetsFromPayload,
} from '../utils/exportUtils.ts';
import { getProjectTabs, type ProjectTabs } from './projectTabs.ts';
import type { DirectoryHandleLike } from './homeFolder.ts';
import { messages } from '../i18n/index.ts';

// ---------------------------------------------------------------------------
// Environment (browser boundary)
// ---------------------------------------------------------------------------

export interface FileHandleLike {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState | string>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState | string>;
  /** Whether both handles point at the same file on disk. */
  isSameEntry?(other: FileHandleLike): Promise<boolean>;
}

/** The picker's file type, described in the current language (#189). */
const pickerTypes = () => [
  { description: messages().files.pickerDescription, accept: { 'application/json': ['.json'] } },
];

export interface ProjectFilesEnv {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: ReturnType<typeof pickerTypes>;
    /** Where the picker opens (the Home folder, #140). */
    startIn?: DirectoryHandleLike;
  }) => Promise<FileHandleLike>;
  showOpenFilePicker?: (options: {
    types: ReturnType<typeof pickerTypes>;
    multiple: false;
  }) => Promise<FileHandleLike[]>;
  /** Fallback file chooser (`<input type="file">`); resolves to null when cancelled. */
  pickFileWithInput: () => Promise<File | null>;
  download: (content: string, fileName: string) => void;
  notify: (message: string) => void;
}

export type ProjectFileStatus =
  | { kind: 'idle' }
  | { kind: 'needs-reconnect'; fileName: string }
  | { kind: 'error'; fileName: string; message: string };

/** `not-ready`: this tab has not opened its project yet. */
export type SaveResult = 'saved' | 'downloaded' | 'cancelled' | 'failed' | 'not-ready';
export type OpenResult = 'opened' | 'cancelled' | 'failed' | 'not-ready';
/** Opening a known file (recent, Home). `missing`: the project or its file is gone (moved or deleted). */
export type FileOpenResult = OpenResult | 'missing';

export interface ProjectFiles {
  /** ⌘S */
  save(): Promise<SaveResult>;
  /** ⌘O */
  open(): Promise<OpenResult>;
  /** Reopens a recent project, from its local file when it has one (#138). */
  openRecent(projectId: string): Promise<FileOpenResult>;
  /** Opens a local project file by its handle, e.g. from the Home folder (#140). */
  openFileHandle(handle: FileHandleLike): Promise<FileOpenResult>;
  /** Puts a local project file into IndexedDB for a new tab to open; its id, or null (#141). */
  stageFileHandle(handle: FileHandleLike): Promise<string | null>;
  /** Readies a recent project for a new tab, re-reading its file; its id, or null when gone (#168). */
  stageRecent(projectId: string): Promise<string | null>;
  /**
   * Save as: asks for a new file and makes it the project's master copy, whether it is a draft or a
   * file project and whether or not it is open in this tab (#139, #175).
   */
  saveAs(projectId: string): Promise<SaveResult>;
  /**
   * Changes a project's description or a draft's name, open here or not; a file project is written
   * back to its file. False when the project is gone or a file project would be renamed (#173, #175).
   */
  updateDetails(projectId: string, details: ProjectDetails): Promise<boolean>;
  /** Re-grants write permission (must run from a user gesture) and writes the latest state. */
  reconnect(): Promise<boolean>;
  /** Writes a pending automatic save now (page hidden, before unload). */
  flushPending(): Promise<void>;
  getStatus(): ProjectFileStatus;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

type StoreState = ReturnType<BoundProjectStore['getState']>;
/** Anything `.neuro.json` can be written from: the live store state or a stored record. */
type ProjectSource = StoreState | ProjectRecord;
const projectIdOf = (source: ProjectSource) => ('project' in source ? source.project.id : source.id);

const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError';
const fileNameFor = (name: string) => `${name || 'untitled'}.neuro.json`;

function fileHandleOf(state: StoreState): FileHandleLike | null {
  const location = state.projectLocation;
  return location.kind === 'file' && location.handle ? (location.handle as FileHandleLike) : null;
}

/** True when the document itself changed (a location-only change is not a document edit). */
function documentChanged(current: StoreState, previous: StoreState): boolean {
  return (
    current.project !== previous.project ||
    current.boards !== previous.boards ||
    current.pages !== previous.pages ||
    current.nodes !== previous.nodes ||
    current.edges !== previous.edges ||
    current.activePageId !== previous.activePageId
  );
}

/**
 * What this device last wrote to a project's file: the file's modification time right after the
 * write (to notice the file changing elsewhere) and when the write finished (to notice later
 * cache saves the file never received). Kept in `settings`, outside the document.
 */
interface FileSyncRecord {
  fileModified: number;
  writtenAt: number;
}
const fileSyncKey = (projectId: string) => `fileSync:${projectId}`;

// ---------------------------------------------------------------------------
// Controller
// ---------------------------------------------------------------------------

/** A file project is named after its file (#173): `Ideas.neuro.json` → `Ideas`. */
export function projectNameFromFileName(fileName: string): string {
  return fileName.replace(/\.neuro\.json$/i, '').replace(/\.json$/i, '');
}

export function createProjectFiles(
  store: BoundProjectStore,
  database: CreativeNeuroDB,
  tabs: Pick<ProjectTabs, 'openProject' | 'getStatus'>,
  env: ProjectFilesEnv,
  {
    debounceMs = 2000,
    startIn = async () => undefined,
  }: { debounceMs?: number; startIn?: () => Promise<DirectoryHandleLike | undefined> } = {}
): ProjectFiles {
  const repo = repositoryFor(database);
  const status = observableValue<ProjectFileStatus>({ kind: 'idle' });
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: StoreState | null = null;

  const setStatus = status.set;

  const cancelPending = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };

  /**
   * Writes `state` to `handle`. Without write permission (which only a user gesture can grant),
   * the status asks to reconnect; IndexedDB still holds the edit meanwhile.
   */
  const writeFile = async (
    source: ProjectSource,
    handle: FileHandleLike,
    { askPermission = false }: { askPermission?: boolean } = {}
  ): Promise<boolean> => {
    const descriptor = { mode: 'readwrite' as const };
    let permission = (await handle.queryPermission?.(descriptor)) ?? 'granted';
    if (permission !== 'granted' && askPermission) {
      permission = (await handle.requestPermission?.(descriptor)) ?? 'denied';
    }
    if (permission !== 'granted') {
      setStatus({ kind: 'needs-reconnect', fileName: handle.name });
      return false;
    }
    try {
      const content = await exportProjectAsJsonWithAssets(source, database);
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      const sync: FileSyncRecord = {
        fileModified: (await handle.getFile()).lastModified,
        writtenAt: Date.now(),
      };
      await database.settings.put({ key: fileSyncKey(projectIdOf(source)), value: sync });
      setStatus({ kind: 'idle' });
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus({ kind: 'error', fileName: handle.name, message });
      env.notify(messages().files.cannotWrite(handle.name, message));
      return false;
    }
  };

  const writePendingNow = async () => {
    const state = pending;
    cancelPending();
    const handle = state && fileHandleOf(state);
    if (state && handle) await writeFile(state, handle);
  };

  const unsubscribe = store.subscribe((current, previous) => {
    if (!documentChanged(current, previous)) return;
    // Leaving a file project (switch / new project): write its pending edit to its own file now.
    if (pending && pending.project.id !== current.project.id) void writePendingNow();
    // Loading a project is not an edit: don't write (or ask for permission) until it is edited.
    if (current.project.id !== previous.project.id) return;
    if (!fileHandleOf(current)) {
      cancelPending();
      return;
    }
    if (timer) clearTimeout(timer);
    pending = current;
    timer = setTimeout(() => void writePendingNow(), debounceMs);
  });

  const ownsProject = () => tabs.getStatus().kind === 'editing';

  /** Asks where to save; null when the picker was cancelled. */
  const pickSaveHandle = async (name: string): Promise<FileHandleLike | null> => {
    try {
      return await env.showSaveFilePicker!({
        suggestedName: fileNameFor(name),
        types: pickerTypes(),
        startIn: await startIn(),
      });
    } catch (error) {
      if (isAbortError(error)) return null;
      throw error;
    }
  };

  /** Asks for a new file and makes it the master copy of this tab's project. */
  const saveCurrentAs = async (): Promise<SaveResult> => {
    const state = store.getState();
    if (!env.showSaveFilePicker) {
      env.download(await exportProjectAsJsonWithAssets(state, database), fileNameFor(state.project.name));
      env.notify(messages().files.downloaded);
      return 'downloaded';
    }
    const handle = await pickSaveHandle(state.project.name);
    if (!handle) return 'cancelled';
    // Record the new name and location in the cache first, so the file write is the last thing to happen.
    cancelPending();
    store.getState().setProjectDetails({ name: projectNameFromFileName(handle.name) });
    store.getState().setProjectLocation({ kind: 'file', fileName: handle.name, handle });
    await flushAutoSave(store, database);
    if (!(await writeFile(store.getState(), handle, { askPermission: true }))) return 'failed';
    env.notify(messages().files.saved);
    return 'saved';
  };

  const save = async (): Promise<SaveResult> => {
    if (!ownsProject()) return 'not-ready';
    const state = store.getState();
    if (state.projectLocation.kind === 'cloud') {
      // The cloud is the master copy and is saved as you edit: ⌘S just makes sure it is written now.
      cancelPending();
      await flushAutoSave(store, database);
      env.notify(messages().files.saved);
      return 'saved';
    }
    const existing = fileHandleOf(state);
    if (!existing) return saveCurrentAs();
    cancelPending();
    const ok = await writeFile(state, existing, { askPermission: true });
    if (ok) env.notify(messages().files.saved);
    return ok ? 'saved' : 'failed';
  };

  const saveAs = async (projectId: string): Promise<SaveResult> => {
    if (store.getState().project.id === projectId) return ownsProject() ? saveCurrentAs() : 'not-ready';
    // A tab with this project open is told by the save and reloads it, file location included.
    const record = await repo.load(projectId);
    if (!record) return 'failed';

    if (!env.showSaveFilePicker) {
      env.download(await exportProjectAsJsonWithAssets(record, database), fileNameFor(record.name));
      env.notify(messages().files.downloaded);
      return 'downloaded';
    }
    const handle = await pickSaveHandle(record.name);
    if (!handle) return 'cancelled';
    const named = { ...record, name: projectNameFromFileName(handle.name) };
    if (!(await writeFile(named, handle, { askPermission: true }))) return 'failed';
    await repo.save({ ...named, location: { kind: 'file', fileName: handle.name, handle } });
    env.notify(messages().files.saved);
    return 'saved';
  };

  const updateDetails = async (
    projectId: string,
    details: ProjectDetails
  ): Promise<boolean> => {
    if (store.getState().project.id === projectId && ownsProject()) {
      // A file project is named after its file (#173).
      if (details.name !== undefined && store.getState().projectLocation.kind === 'file') return false;
      store.getState().setProjectDetails(details); // written back to its file like any edit
      await flushAutoSave(store, database); // stored now, so the Workspace lists the change
      return true;
    }
    const record = await repo.load(projectId);
    if (!record) return false;
    const location = record.location;
    if (details.name !== undefined && location?.kind === 'file') return false;
    const updated = { ...record, ...details, updatedAt: Date.now() };
    await repo.save(updated);
    const handle = location?.kind === 'file' ? (location.handle as FileHandleLike | undefined) : undefined;
    // The file is the master copy: a change that did not reach it is not saved (#178).
    if (handle && !(await writeFile(updated, handle, { askPermission: true }))) {
      env.notify(messages().files.keptInBrowser(handle.name));
      return false;
    }
    return true;
  };

  const chooseFile = async (): Promise<{ file: File; handle: FileHandleLike | null } | null> => {
    if (!env.showOpenFilePicker) {
      const file = await env.pickFileWithInput();
      return file ? { file, handle: null } : null;
    }
    try {
      const [handle] = await env.showOpenFilePicker({ types: pickerTypes(), multiple: false });
      return { file: await handle.getFile(), handle };
    } catch (error) {
      if (isAbortError(error)) return null;
      throw error;
    }
  };

  /**
   * The cache wins only when the file is exactly as this device last wrote it and the cache was
   * saved after that write; a file changed anywhere else (or never written here) wins.
   */
  const cacheHasUnwrittenEdits = async (cached: ProjectRecord | null, file: File) => {
    if (!cached) return false;
    const sync = (await database.settings.get(fileSyncKey(cached.id)))?.value as FileSyncRecord | undefined;
    return Boolean(sync && sync.fileModified === file.lastModified && cached.updatedAt > sync.writtenAt);
  };

  const open = async (): Promise<OpenResult> => {
    if (!ownsProject()) return 'not-ready';
    const chosen = await chooseFile();
    return chosen ? openChosen(chosen) : 'cancelled';
  };

  /** Reopens a project from the recent list: its file when it has one, else the browser copy (#138). */
  const openRecent = async (projectId: string): Promise<FileOpenResult> => {
    if (!ownsProject()) return 'not-ready';
    const record = await repo.load(projectId);
    if (!record) return 'missing';
    const location = record.location;
    const handle = location?.kind === 'file' ? (location.handle as FileHandleLike | undefined) : undefined;
    if (!handle) {
      await tabs.openProject(projectId);
      return 'opened';
    }
    return openFileHandle(handle);
  };

  /** Asks for read/write access when it is not granted yet (needs a user gesture). */
  const hasReadWritePermission = async (handle: FileHandleLike) => {
    const descriptor = { mode: 'readwrite' as const };
    if ((await handle.queryPermission?.(descriptor)) === 'granted') return true;
    return ((await handle.requestPermission?.(descriptor)) ?? 'granted') === 'granted';
  };

  /**
   * For ⌘ + click on a recent project (#168): a file project is re-read from its file (asking for
   * permission) and staged for the new tab; a draft needs nothing. Null when the file is gone.
   */
  const stageRecent = async (projectId: string): Promise<string | null> => {
    const record = await repo.load(projectId);
    if (!record) return null;
    const location = record.location;
    const handle = location?.kind === 'file' ? (location.handle as FileHandleLike | undefined) : undefined;
    if (!handle) return projectId;
    if (!(await hasReadWritePermission(handle))) return null;
    return stageFileHandle(handle);
  };

  /** Opens a local project file by its handle (asking for permission when needed). */
  const openFileHandle = async (handle: FileHandleLike): Promise<FileOpenResult> => {
    if (!ownsProject()) return 'not-ready';
    if (!(await hasReadWritePermission(handle))) return 'cancelled';
    let file: File;
    try {
      file = await handle.getFile();
    } catch (error) {
      if (error instanceof Error && error.name === 'NotFoundError') return 'missing';
      throw error;
    }
    return openChosen({ file, handle });
  };

  /**
   * Reads a chosen file into IndexedDB (a newer cached copy wins, see cacheHasUnwrittenEdits) without
   * touching this tab. Null when the file is not a Creative-Neuro project.
   */
  const stageChosen = async ({ file, handle }: { file: File; handle: FileHandleLike | null }) => {
    let payload: ReturnType<typeof importProjectFromJson>;
    try {
      payload = importProjectFromJson(await file.text());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      env.notify(messages().files.cannotOpen(file.name, message));
      return null;
    }

    const cached = handle ? await repo.load(payload.id) : null;
    const cacheIsNewer = await cacheHasUnwrittenEdits(cached, file);
    let record: ProjectRecord | null = cacheIsNewer ? cached : validateAndSanitizeProjectRecord(payload);
    if (!record) {
      env.notify(messages().files.notAProject(file.name));
      return null;
    }
    if (!cacheIsNewer) await restoreAssetsFromPayload(payload, database);
    record = {
      ...record,
      name: projectNameFromFileName(file.name), // #173: renamed on disk → renamed here
      location: handle ? { kind: 'file', fileName: handle.name, handle } : { kind: 'draft' },
    };
    await repo.save(record);
    return { record, cacheIsNewer };
  };

  /** Stages a local file into IndexedDB for another tab to open by id (#141). Null if unreadable. */
  const stageFileHandle = async (handle: FileHandleLike): Promise<string | null> => {
    let file: File;
    try {
      file = await handle.getFile();
    } catch {
      return null;
    }
    return (await stageChosen({ file, handle }))?.record.id ?? null;
  };

  const openChosen = async (chosen: { file: File; handle: FileHandleLike | null }): Promise<OpenResult> => {
    const staged = await stageChosen(chosen);
    if (!staged) return 'failed';
    const { record, cacheIsNewer } = staged;
    const { handle } = chosen;
    const projectId = record.id;

    // Other tabs with this project open reload it when next focused (ADR-0008).
    if (store.getState().project.id === projectId) {
      store.getState().setProject(record);
    } else {
      await tabs.openProject(projectId);
    }
    // Keep the live handle we were just given rather than a copy read back from storage.
    store.getState().setProjectLocation(record.location!);

    if (cacheIsNewer && handle) {
      cancelPending();
      await writeFile(store.getState(), handle);
    }
    return 'opened';
  };

  return {
    save,
    open,
    openRecent,
    openFileHandle,
    stageFileHandle,
    stageRecent,
    saveAs,
    updateDetails,
    async reconnect() {
      cancelPending();
      const state = store.getState();
      const handle = fileHandleOf(state);
      return handle ? writeFile(state, handle, { askPermission: true }) : false;
    },
    flushPending: writePendingNow,
    getStatus: status.get,
    subscribe: status.subscribe,
    dispose() {
      cancelPending();
      unsubscribe();
    },
  };
}

// ---------------------------------------------------------------------------
// Browser wiring
// ---------------------------------------------------------------------------

function pickFileWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

export function createBrowserProjectFilesEnv(notify: (message: string) => void): ProjectFilesEnv {
  const host = window as unknown as {
    showSaveFilePicker?: ProjectFilesEnv['showSaveFilePicker'];
    showOpenFilePicker?: ProjectFilesEnv['showOpenFilePicker'];
  };
  // Resolved at call time, so the current `window` pickers are used.
  return {
    showSaveFilePicker: host.showSaveFilePicker
      ? (options) => host.showSaveFilePicker!(options)
      : undefined,
    showOpenFilePicker: host.showOpenFilePicker
      ? (options) => host.showOpenFilePicker!(options)
      : undefined,
    pickFileWithInput,
    download: (content, fileName) => downloadTextFile(content, fileName),
    notify,
  };
}

const browserFiles = lazySingleton(async (): Promise<ProjectFiles> => {
  const [{ useProjectStore }, { db }] = await Promise.all([
    import('../store/projectStore.ts'),
    import('../db/index.ts'),
  ]);
  const files = createProjectFiles(
    useProjectStore,
    db,
    await getProjectTabs(),
    createBrowserProjectFilesEnv(notify),
    // ⌘S opens its save picker in the Home folder (#140).
    { startIn: async () => (await (await import('./homeFolder.ts')).getHomeFolder()).getHandleForPicker() }
  );
  const flush = () => void files.flushPending();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
  return files;
});

/** The file controller for this tab; writes pending edits when the page is hidden. */
export const getProjectFiles = (): Promise<ProjectFiles> => browserFiles.get();

export const useProjectFileStatus = (): ProjectFileStatus =>
  useControllerStatus<ProjectFileStatus>(browserFiles, { kind: 'idle' });

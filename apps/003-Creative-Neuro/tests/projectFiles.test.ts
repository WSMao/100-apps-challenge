/**
 * #136 — ⌘S saves the project to a local `.neuro.json` (the master copy), later edits are written
 * back automatically, and ⌘O opens a local file. The disk, the pickers, downloads and other tabs
 * exist only through browser-boundary fakes.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, flushAutoSave, repositoryFor, saveProjectToDb } from '../src/db/index.ts';
import { createProjectTabs, projectLockName, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import {
  createProjectFiles,
  projectNameFromFileName,
  type ProjectFiles,
  type ProjectFilesEnv,
} from '../src/workspace/projectFiles.ts';
import { exportProjectAsJson, importProjectFromJson } from '../src/utils/exportUtils.ts';
import { FakeChannelHub, FakeFileHandle, FakeLockManager } from './helpers/browserFakes.ts';

const DEBOUNCE_MS = 2000;

const abortError = () => Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });

describe('#136 local project files', () => {
  let locks: FakeLockManager;
  let tabs: ProjectTabs;
  let files: ProjectFiles;
  let env: ProjectFilesEnv & {
    saveHandles: FakeFileHandle[];
    openHandles: FakeFileHandle[];
    inputFile: File | null;
    downloads: Array<{ content: string; fileName: string }>;
    messages: string[];
    saveOptions: unknown[];
  };

  const addMarker = (label: string) =>
    useProjectStore.getState().addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      data: { label, layoutMode: 'manual' },
    });
  const fileHas = (handle: FakeFileHandle, label: string) =>
    Object.values(importProjectFromJson(handle.content).nodes).some((n) => n.data?.label === label);

  const tabsEnv = () => {
    let url = new URL('file:///app/index.html');
    return {
      locks,
      channel: new FakeChannelHub().channel(),
      getUrl: () => new URL(url),
      replaceUrl: (next: URL) => {
        url = new URL(next);
      },
      hasFocus: () => true,
      onFocusChange: () => {},
      notify: () => {},
    };
  };

  const setup = async (overrides: Partial<ProjectFilesEnv> = {}) => {
    const fileEnv = {
      saveHandles: [] as FakeFileHandle[],
      openHandles: [] as FakeFileHandle[],
      inputFile: null as File | null,
      downloads: [] as Array<{ content: string; fileName: string }>,
      messages: [] as string[],
      saveOptions: [] as unknown[],
    };
    env = {
      ...fileEnv,
      showSaveFilePicker: async (options) => {
        env.saveOptions.push(options);
        const handle = env.saveHandles.shift();
        if (!handle) throw abortError();
        return handle;
      },
      showOpenFilePicker: async () => {
        const handle = env.openHandles.shift();
        if (!handle) throw abortError();
        return [handle];
      },
      pickFileWithInput: async () => env.inputFile,
      download: (content, fileName) => env.downloads.push({ content, fileName }),
      notify: (message) => env.messages.push(message),
      ...overrides,
    };
    tabs = createProjectTabs(useProjectStore, db, tabsEnv());
    await tabs.openInitialProject();
    files = createProjectFiles(useProjectStore, db, tabs, env, { debounceMs: DEBOUNCE_MS });
  };

  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    locks = new FakeLockManager();
  });

  afterEach(() => {
    files?.dispose();
    tabs?.dispose();
    vi.useRealTimers();
  });

  // -------------------------------------------------------------------------
  // ⌘S
  // -------------------------------------------------------------------------

  it('⌘S on a draft asks where to save, writes the project there and makes it the master copy', async () => {
    await setup();
    const name = useProjectStore.getState().project.name;
    const handle = new FakeFileHandle(`${name}.neuro.json`);
    env.saveHandles.push(handle);
    addMarker('saved-by-cmd-s');

    expect(await files.save()).toBe('saved');
    expect(env.saveOptions[0]).toMatchObject({ suggestedName: `${name}.neuro.json` });
    expect(importProjectFromJson(handle.content).id).toBe(useProjectStore.getState().project.id);
    expect(fileHas(handle, 'saved-by-cmd-s')).toBe(true);
    expect(useProjectStore.getState().projectLocation).toMatchObject({ kind: 'file', fileName: handle.name });
    expect(env.messages).toContain('Saved');
  });

  it('⌘S cancelled in the picker keeps the project a draft', async () => {
    await setup();
    expect(await files.save()).toBe('cancelled');
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });
  });

  it('⌘S on a file project writes to the same file without asking again', async () => {
    await setup();
    const handle = new FakeFileHandle('plan.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    addMarker('second-save');

    expect(await files.save()).toBe('saved');
    expect(env.saveOptions).toHaveLength(1);
    expect(fileHas(handle, 'second-save')).toBe(true);
  });

  it('⌘S without the File System Access API downloads the file and keeps a draft', async () => {
    await setup({ showSaveFilePicker: undefined });
    expect(await files.save()).toBe('downloaded');
    const name = useProjectStore.getState().project.name;
    expect(env.downloads[0].fileName).toBe(`${name}.neuro.json`);
    expect(importProjectFromJson(env.downloads[0].content).id).toBe(useProjectStore.getState().project.id);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });
  });

  // -------------------------------------------------------------------------
  // Writing back automatically
  // -------------------------------------------------------------------------

  it('writes edits back to the file about 2 seconds after editing stops', async () => {
    await setup();
    const handle = new FakeFileHandle('auto.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    vi.useFakeTimers();

    addMarker('auto-written');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS - 100);
    expect(fileHas(handle, 'auto-written')).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(fileHas(handle, 'auto-written')).toBe(true);
  });

  it('never writes a draft to disk', async () => {
    await setup();
    const handle = new FakeFileHandle('unused.neuro.json');
    vi.useFakeTimers();
    addMarker('draft-edit');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2);
    expect(handle.writes).toBe(0);
    expect(env.downloads).toHaveLength(0);
  });

  it('writes the pending edit of the previous file project immediately when switching projects', async () => {
    await setup();
    const handle = new FakeFileHandle('first.neuro.json');
    env.saveHandles.push(handle);
    await files.save();

    addMarker('before-switch');
    await tabs.createProject('Next');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fileHas(handle, 'before-switch')).toBe(true);
  });

  it('flushPending writes the pending edit right away (page hidden)', async () => {
    await setup();
    const handle = new FakeFileHandle('hidden.neuro.json');
    env.saveHandles.push(handle);
    await files.save();

    addMarker('on-hide');
    await files.flushPending();
    expect(fileHas(handle, 'on-hide')).toBe(true);
  });

  it('asks to reconnect when permission was lost, and writes once reconnected', async () => {
    await setup();
    const handle = new FakeFileHandle('perm.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    handle.permission = 'prompt';

    addMarker('while-disconnected');
    await files.flushPending();
    expect(files.getStatus()).toEqual({ kind: 'needs-reconnect', fileName: 'perm.neuro.json' });
    expect(fileHas(handle, 'while-disconnected')).toBe(false);

    expect(await files.reconnect()).toBe(true);
    expect(files.getStatus()).toEqual({ kind: 'idle' });
    expect(fileHas(handle, 'while-disconnected')).toBe(true);
  });

  it('opening a file project does not write (or ask for permission) until it is edited', async () => {
    await setup();
    const handle = new FakeFileHandle('quiet.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    const fileProject = useProjectStore.getState().project.id;
    await tabs.createProject('Other');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const writesBefore = handle.writes;
    handle.permission = 'prompt'; // e.g. after a browser restart

    vi.useFakeTimers();
    await tabs.openProject(fileProject);
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2);
    expect(handle.writes).toBe(writesBefore);
    expect(files.getStatus()).toEqual({ kind: 'idle' });
  });

  it('reports a failed write', async () => {
    await setup();
    const handle = new FakeFileHandle('broken.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    handle.failWrites = true;

    addMarker('cannot-write');
    await files.flushPending();
    expect(files.getStatus()).toMatchObject({ kind: 'error' });
    expect(env.messages.some((m) => m.includes('broken.neuro.json'))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // ⌘O
  // -------------------------------------------------------------------------

  const projectFileFor = (name: string, label: string, lastModified: number) => {
    const id = useProjectStore.getState().createProject(name);
    addMarker(label);
    const content = exportProjectAsJson(useProjectStore.getState());
    useProjectStore.getState().resetToSeed();
    return { id, handle: new FakeFileHandle(`${name}.neuro.json`, content, lastModified) };
  };

  it('⌘O opens a local file in this tab and writes later edits back to it', async () => {
    const { id, handle } = projectFileFor('Opened', 'from-disk', Date.now());
    await setup();
    env.openHandles.push(handle);

    expect(await files.open()).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe(id);
    expect(Object.values(useProjectStore.getState().nodes).some((n) => n.data?.label === 'from-disk')).toBe(true);
    expect(useProjectStore.getState().projectLocation).toMatchObject({ kind: 'file', fileName: handle.name });

    addMarker('edited-after-open');
    await files.flushPending();
    expect(fileHas(handle, 'edited-after-open')).toBe(true);
  });

  it('⌘O prefers the IndexedDB copy when it holds edits the file never received', async () => {
    await setup();
    const handle = new FakeFileHandle('cached.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    const projectId = useProjectStore.getState().project.id;

    // Later, an edit reaches IndexedDB but writing it to the file fails.
    await new Promise((resolve) => setTimeout(resolve, 5));
    handle.failWrites = true;
    addMarker('only-in-cache');
    await files.flushPending();
    await flushAutoSave(useProjectStore, db);
    handle.failWrites = false;
    expect(fileHas(handle, 'only-in-cache')).toBe(false);

    await tabs.createProject('Elsewhere');
    env.openHandles.push(handle);
    expect(await files.open()).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe(projectId);
    expect(Object.values(useProjectStore.getState().nodes).some((n) => n.data?.label === 'only-in-cache')).toBe(true);
    expect(fileHas(handle, 'only-in-cache')).toBe(true);
  });

  it('⌘O takes the file when it was changed elsewhere (e.g. synced from another computer)', async () => {
    await setup();
    await tabs.createProject('Synced');
    const handle = new FakeFileHandle('synced.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    const projectId = useProjectStore.getState().project.id;

    // Another computer rewrites the file after our last write…
    await new Promise((resolve) => setTimeout(resolve, 5));
    const external = importProjectFromJson(handle.content);
    // (The name always comes from the file name, #173: mark the content through the description.)
    external.description = 'Edited on another computer';
    external.project.description = 'Edited on another computer';
    handle.content = JSON.stringify(external);
    handle.lastModified = Date.now();

    // …and the local cache is saved later still (an edit whose file write never happened).
    await new Promise((resolve) => setTimeout(resolve, 5));
    handle.failWrites = true;
    addMarker('local-edit');
    await files.flushPending();
    await flushAutoSave(useProjectStore, db);
    handle.failWrites = false;

    await tabs.createProject('Elsewhere');
    env.openHandles.push(handle);
    expect(await files.open()).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe(projectId);
    expect(useProjectStore.getState().project.description).toBe('Edited on another computer');
  });

  it('⌘S and ⌘O do nothing before the tab has opened its project', async () => {
    await setup();
    tabs.dispose();
    files.dispose();
    tabs = createProjectTabs(useProjectStore, db, tabsEnv()); // not opened yet: status loading
    files = createProjectFiles(useProjectStore, db, tabs, env, { debounceMs: DEBOUNCE_MS });
    env.saveHandles.push(new FakeFileHandle('wrong.neuro.json'));

    expect(await files.save()).toBe('not-ready');
    expect(await files.open()).toBe('not-ready');
    expect(env.saveOptions).toHaveLength(0);
    expect(env.downloads).toHaveLength(0);
  });

  it('⌘O opens a project that another tab also has open (both stay editable)', async () => {
    const { id, handle } = projectFileFor('Elsewhere', 'x', Date.now());
    await setup();
    locks.holdFromOtherTab(projectLockName(id));
    await new Promise((resolve) => setTimeout(resolve, 0));
    env.openHandles.push(handle);

    expect(await files.open()).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe(id);
  });

  it('⌘O without the File System Access API opens the chosen file as a draft', async () => {
    const { id, handle } = projectFileFor('Fallback', 'via-input', Date.now());
    await setup({ showOpenFilePicker: undefined });
    env.inputFile = await handle.getFile();

    expect(await files.open()).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe(id);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });
  });

  it('⌘O reports a file that is not a Creative-Neuro project', async () => {
    await setup();
    env.openHandles.push(new FakeFileHandle('notes.neuro.json', 'not json'));
    expect(await files.open()).toBe('failed');
    expect(env.messages.some((m) => m.includes('notes.neuro.json'))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // #173 a file project's name is its file name
  // -------------------------------------------------------------------------

  it('#173 derives the project name from the file name', () => {
    expect(projectNameFromFileName('Foo.neuro.json')).toBe('Foo');
    expect(projectNameFromFileName('Bar.NEURO.JSON')).toBe('Bar');
    expect(projectNameFromFileName('plain.json')).toBe('plain');
    expect(projectNameFromFileName('no-extension')).toBe('no-extension');
  });

  it('#173 opening a file names the project after the file, not the name inside it', async () => {
    const { id, handle } = projectFileFor('Inside', 'named', Date.now());
    const renamed = new FakeFileHandle('Renamed on disk.neuro.json', handle.content, handle.lastModified);
    await setup();
    env.openHandles.push(renamed);

    expect(await files.open()).toBe('opened');
    expect(useProjectStore.getState().project).toMatchObject({ id, name: 'Renamed on disk' });
    expect((await repositoryFor(db).load(id))?.name).toBe('Renamed on disk');
  });

  it('#173 saving a draft as a file names the project after the chosen file, outside undo history', async () => {
    await setup();
    useProjectStore.temporal.getState().clear();
    env.saveHandles.push(new FakeFileHandle('Chosen name.neuro.json'));

    expect(await files.save()).toBe('saved');
    expect(useProjectStore.getState().project.name).toBe('Chosen name');
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(0);
  });

  it('#173 the written file carries the file name as its project name', async () => {
    await setup();
    const handle = new FakeFileHandle('Written.neuro.json');
    env.saveHandles.push(handle);
    await files.save();
    expect(importProjectFromJson(handle.content).project.name).toBe('Written');
  });
});

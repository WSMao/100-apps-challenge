/**
 * #140 — A Home folder: chosen once, remembered in IndexedDB, its top-level `.neuro.json` files listed
 * fresh from disk; ⌘S on a draft opens the save picker in it. The folder and picker are browser-
 * boundary fakes.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, saveProjectToDb } from '../src/db/index.ts';
import { createHomeFolder, type HomeFolder } from '../src/workspace/homeFolder.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { createProjectFiles, type ProjectFiles } from '../src/workspace/projectFiles.ts';
import { exportProjectAsJson } from '../src/utils/exportUtils.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import { FakeChannelHub, FakeDirectoryHandle, FakeFileHandle, FakeLockManager } from './helpers/browserFakes.ts';

const projectFile = (fileName: string, id: string, name: string, lastModified: number) => {
  const seed = createSeedProject();
  const content = exportProjectAsJson({ ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges });
  return new FakeFileHandle(fileName, content, lastModified);
};

describe('#140 Home folder', () => {
  let folder: FakeDirectoryHandle;
  let home: HomeFolder;
  let pickerCalls: number;

  beforeEach(async () => {
    await db.settings.clear();
    folder = new FakeDirectoryHandle('My Projects');
    folder.add(projectFile('b-plan.neuro.json', 'p-b', 'Plan', 2000));
    folder.add(projectFile('a-notes.neuro.json', 'p-a', 'Notes', 1000));
    folder.add(new FakeFileHandle('readme.txt', 'hi', 3000));
    folder.add(new FakeDirectoryHandle('archive')).add(projectFile('old.neuro.json', 'p-old', 'Old', 1));
    pickerCalls = 0;
    home = createHomeFolder(db, {
      showDirectoryPicker: async () => {
        pickerCalls += 1;
        return folder;
      },
    });
  });

  it('is unset until a folder is chosen, then lists its top-level project files', async () => {
    expect(await home.getStatus()).toEqual({ kind: 'unset' });
    expect(await home.choose()).toBe(true);
    expect(await home.getStatus()).toEqual({ kind: 'ready', folderName: 'My Projects' });

    const files = await home.listFiles();
    expect(files.map((f) => [f.name, f.lastModified])).toEqual([
      ['a-notes.neuro.json', 1000],
      ['b-plan.neuro.json', 2000],
    ]);
  });

  it('is remembered across start-ups (the handle lives in IndexedDB)', async () => {
    await home.choose();
    const later = createHomeFolder(db, { showDirectoryPicker: async () => folder });
    expect(await later.getStatus()).toEqual({ kind: 'ready', folderName: 'My Projects' });
  });

  it('reads the folder fresh, so files added or deleted outside the app show up', async () => {
    await home.choose();
    folder.add(projectFile('c-new.neuro.json', 'p-c', 'New', 4000));
    folder.children.delete('a-notes.neuro.json');
    expect((await home.listFiles()).map((f) => f.name)).toEqual(['b-plan.neuro.json', 'c-new.neuro.json']);
  });

  it('#168 one unreadable file does not hide the others', async () => {
    await home.choose();
    (folder.children.get('a-notes.neuro.json') as FakeFileHandle).removed = true;
    expect((await home.listFiles()).map((f) => f.name)).toEqual(['b-plan.neuro.json']);
  });

  it('asks to reconnect when permission was lost, and lists again once reconnected', async () => {
    await home.choose();
    folder.permission = 'prompt';
    expect(await home.getStatus()).toEqual({ kind: 'needs-reconnect', folderName: 'My Projects' });
    expect(await home.listFiles()).toEqual([]);

    expect(await home.reconnect()).toBe(true);
    expect((await home.listFiles()).length).toBe(2);
  });

  it('can be cleared, and is unsupported without the directory picker', async () => {
    await home.choose();
    await home.clear();
    expect(await home.getStatus()).toEqual({ kind: 'unset' });
    expect(createHomeFolder(db, {}).supported).toBe(false);
  });

  it('a cancelled folder picker changes nothing', async () => {
    const cancelling = createHomeFolder(db, {
      showDirectoryPicker: async () => {
        throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      },
    });
    expect(await cancelling.choose()).toBe(false);
    expect(await cancelling.getStatus()).toEqual({ kind: 'unset' });
  });
});

describe('#140 Home and project files', () => {
  let tabs: ProjectTabs;
  let files: ProjectFiles;
  let folder: FakeDirectoryHandle;
  let saveOptions: Array<{ startIn?: unknown }>;

  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    let url = new URL('file:///app/index.html');
    tabs = createProjectTabs(useProjectStore, db, {
      locks: new FakeLockManager(),
      channel: new FakeChannelHub().channel(),
      getUrl: () => new URL(url),
      replaceUrl: (next) => {
        url = new URL(next);
      },
      hasFocus: () => true,
      onFocusChange: () => {},
      notify: () => {},
    });
    await tabs.openInitialProject();
    folder = new FakeDirectoryHandle('My Projects');
    const home = createHomeFolder(db, { showDirectoryPicker: async () => folder });
    await home.choose();
    saveOptions = [];
    files = createProjectFiles(
      useProjectStore,
      db,
      tabs,
      {
        showSaveFilePicker: async (options) => {
          saveOptions.push(options);
          return folder.add(new FakeFileHandle(options.suggestedName)) as FakeFileHandle;
        },
        pickFileWithInput: async () => null,
        download: () => {},
        notify: () => {},
      },
      { startIn: () => home.getHandleForPicker() }
    );
  });

  afterEach(() => {
    files.dispose();
    tabs.dispose();
  });

  it('⌘S on a draft opens the save picker in the Home folder', async () => {
    expect(await files.save()).toBe('saved');
    expect(saveOptions[0].startIn).toBe(folder);
  });

  it('opens a project file listed in Home', async () => {
    const handle = folder.add(projectFile('listed.neuro.json', 'p-listed', 'Listed', Date.now())) as FakeFileHandle;
    expect(await files.openFileHandle(handle)).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe('p-listed');
    expect(useProjectStore.getState().projectLocation).toMatchObject({ kind: 'file', fileName: 'listed.neuro.json' });
  });
});

/**
 * #141 — Workspace items open in this tab on a click and in a new tab on ⌘/Ctrl + click. A Home file
 * opened in a new tab is first staged into IndexedDB (same file-vs-cache rule as ⌘O) so the new tab
 * can open it by `?project=<id>`.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { projectTabUrl, opensInNewTab } from '../src/workspace/workspaceNavigation.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, repositoryFor, saveProjectToDb } from '../src/db/index.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { createProjectFiles, type ProjectFiles } from '../src/workspace/projectFiles.ts';
import { exportProjectAsJson } from '../src/utils/exportUtils.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import { FakeChannelHub, FakeFileHandle, FakeLockManager } from './helpers/browserFakes.ts';

describe('#141 where a Workspace click opens', () => {
  it('⌘ or Ctrl + click opens a new tab; a plain click stays here', () => {
    expect(opensInNewTab({ metaKey: true, ctrlKey: false })).toBe(true);
    expect(opensInNewTab({ metaKey: false, ctrlKey: true })).toBe(true);
    expect(opensInNewTab({ metaKey: false, ctrlKey: false })).toBe(false);
  });

  it('builds the new tab URL from this page, naming only the project', () => {
    const url = projectTabUrl(new URL('file:///app/index.html?project=old&x=1#top'), 'proj-42');
    expect(url).toBe('file:///app/index.html?project=proj-42');
  });
});

describe('#141 staging a Home file for a new tab', () => {
  let tabs: ProjectTabs;
  let files: ProjectFiles;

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
    files = createProjectFiles(useProjectStore, db, tabs, {
      pickFileWithInput: async () => null,
      download: () => {},
      notify: () => {},
    });
  });

  afterEach(() => {
    files.dispose();
    tabs.dispose();
  });

  it('stores the file project with its file location, without changing this tab', async () => {
    const seed = createSeedProject();
    const onDisk = { ...seed.project, id: 'proj-staged', name: 'Staged', boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges };
    const handle = new FakeFileHandle('staged.neuro.json', exportProjectAsJson(onDisk), Date.now());
    const before = useProjectStore.getState().project.id;

    expect(await files.stageFileHandle(handle)).toBe('proj-staged');
    expect(useProjectStore.getState().project.id).toBe(before);
    expect((await repositoryFor(db).load('proj-staged'))?.location).toMatchObject({ kind: 'file', fileName: 'staged.neuro.json' });
  });

  it('reports a moved or deleted file', async () => {
    const handle = new FakeFileHandle('gone.neuro.json', '{}', 1);
    handle.removed = true;
    expect(await files.stageFileHandle(handle)).toBeNull();
  });
});

/**
 * #138 — The 10 most recently opened projects, shared by all tabs, listed from summaries only.
 * Clicking a local-file entry asks for permission and reopens the file; a moved or deleted file is
 * reported and can be removed from the list.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, repositoryFor, saveProjectToDb, type ProjectRecord } from '../src/db/index.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { createProjectFiles, type ProjectFiles } from '../src/workspace/projectFiles.ts';
import {
  listRecentProjects,
  recordRecentProject,
  removeRecentProject,
  trackRecentProjects,
  RECENT_PROJECT_LIMIT,
} from '../src/workspace/recentProjects.ts';
import { exportProjectAsJson } from '../src/utils/exportUtils.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import { FakeChannelHub, FakeFileHandle, FakeLockManager } from './helpers/browserFakes.ts';

const record = (id: string, name: string, location: ProjectRecord['location'] = { kind: 'draft' }): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location };
};

const tabsEnv = (locks = new FakeLockManager()) => {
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

describe('#138 recent projects list', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.settings.clear();
  });

  it('keeps the 10 most recently opened, newest first, without duplicates', async () => {
    const repo = repositoryFor(db);
    for (let i = 1; i <= 11; i++) {
      await repo.save(record(`p${i}`, `Project ${i}`));
      await recordRecentProject(db, `p${i}`, i);
    }
    await recordRecentProject(db, 'p5', 100); // reopened: moves to the top

    const recent = await listRecentProjects(db);
    expect(recent).toHaveLength(RECENT_PROJECT_LIMIT);
    expect(recent.map((r) => r.id)).toEqual(['p5', 'p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p4', 'p3', 'p2']);
    expect(recent[0]).toMatchObject({ name: 'Project 5', openedAt: 100, locationKind: 'draft' });
  });

  it('#168 a deleted project frees its place, so 10 still show', async () => {
    const repo = repositoryFor(db);
    for (let i = 1; i <= 11; i++) await repo.save(record(`p${i}`, `Project ${i}`));
    for (let i = 1; i <= 10; i++) await recordRecentProject(db, `p${i}`, i);
    await repo.delete('p10');
    await recordRecentProject(db, 'p11', 11);
    expect(await listRecentProjects(db)).toHaveLength(RECENT_PROJECT_LIMIT);
  });

  it('#212 a project listed before its first save stays in Recent once it is saved', async () => {
    // A new draft is recorded when it opens, but its summary is written by the first auto-save; the
    // Workspace can list Recent in between (e.g. switching projects right after creating one).
    await recordRecentProject(db, 'new-draft', 1);
    expect(await listRecentProjects(db)).toEqual([]);

    await repositoryFor(db).save(record('new-draft', 'New draft'));
    expect((await listRecentProjects(db)).map((r) => r.id)).toEqual(['new-draft']);
  });

  it('shows the file name of file projects and skips projects that no longer exist', async () => {
    const repo = repositoryFor(db);
    await repo.save(record('file', 'File project', { kind: 'file', fileName: 'plan.neuro.json' }));
    await repo.save(record('gone', 'Deleted later'));
    await recordRecentProject(db, 'file', 1);
    await recordRecentProject(db, 'gone', 2);
    await repo.delete('gone');

    expect(await listRecentProjects(db)).toMatchObject([{ id: 'file', locationKind: 'file', fileName: 'plan.neuro.json' }]);
    await removeRecentProject(db, 'file');
    expect(await listRecentProjects(db)).toEqual([]);
  });
});

describe('#138 recording and reopening', () => {
  let tabs: ProjectTabs;
  let files: ProjectFiles;
  let stopTracking: () => void;

  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    tabs = createProjectTabs(useProjectStore, db, tabsEnv());
    stopTracking = trackRecentProjects(tabs, db);
    await tabs.openInitialProject();
    files = createProjectFiles(useProjectStore, db, tabs, {
      pickFileWithInput: async () => null,
      download: () => {},
      notify: () => {},
    });
  });

  afterEach(() => {
    stopTracking();
    files.dispose();
    tabs.dispose();
  });

  it('records every project the tab opens', async () => {
    const first = useProjectStore.getState().project.id;
    const second = await tabs.createProject('Second');
    await new Promise((resolve) => setTimeout(resolve, 650)); // saved, so it has a summary
    expect((await listRecentProjects(db)).map((r) => r.id)).toEqual([second, first]);
  });

  it('reopens a recent local file after asking for permission', async () => {
    const id = 'proj-on-disk';
    const onDisk = record(id, 'On disk');
    const handle = new FakeFileHandle('on-disk.neuro.json', exportProjectAsJson(onDisk), Date.now());
    await repositoryFor(db).save({ ...onDisk, location: { kind: 'file', fileName: handle.name, handle } });
    handle.permission = 'prompt'; // e.g. after a browser restart

    expect(await files.openRecent(id)).toBe('opened');
    expect(handle.permission).toBe('granted');
    expect(useProjectStore.getState().project.id).toBe(id);
  });

  it('#168 ⌘ + click on a recent file re-reads the file for the new tab', async () => {
    const onDisk = record('proj-on-disk', 'Name inside the file');
    // The file was renamed on disk; its name is the project's name (#173).
    const handle = new FakeFileHandle('Renamed on disk.neuro.json', exportProjectAsJson(onDisk), Date.now());
    await repositoryFor(db).save({ ...record('proj-on-disk', 'Old cached name'), location: { kind: 'file', fileName: handle.name, handle }, updatedAt: 1 });

    expect(await files.stageRecent('proj-on-disk')).toBe('proj-on-disk');
    expect((await repositoryFor(db).load('proj-on-disk'))?.name).toBe('Renamed on disk');
    handle.removed = true;
    expect(await files.stageRecent('proj-on-disk')).toBeNull();
  });

  it('reports a recent file that was moved or deleted, and opens nothing', async () => {
    const before = useProjectStore.getState().project.id;
    const handle = new FakeFileHandle('moved.neuro.json', '{}', Date.now());
    handle.removed = true;
    await repositoryFor(db).save(record('moved', 'Moved', { kind: 'file', fileName: handle.name, handle }));

    expect(await files.openRecent('moved')).toBe('missing');
    expect(useProjectStore.getState().project.id).toBe(before);
  });

  it('opens a recent draft from the browser copy', async () => {
    await repositoryFor(db).save(record('a-draft', 'A draft'));
    expect(await files.openRecent('a-draft')).toBe('opened');
    expect(useProjectStore.getState().project.id).toBe('a-draft');
  });
});

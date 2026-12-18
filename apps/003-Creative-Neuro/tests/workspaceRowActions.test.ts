/**
 * #175 — What a Workspace row's menu does beyond opening: Save as (drafts and file projects, open
 * here or not), Duplicate (a new draft with its own copies of the images), and editing the
 * description (any project) or the name (drafts only; a file project is named after its file).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, getAsset, repositoryFor, saveAsset, saveProjectToDb, type ProjectRecord, openProjectId } from '../src/db/index.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { createProjectFiles, type ProjectFiles } from '../src/workspace/projectFiles.ts';
import { duplicateProject } from '../src/workspace/duplicateProject.ts';
import { importProjectFromJson } from '../src/utils/exportUtils.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import { FakeChannelHub, FakeFileHandle, FakeLockManager } from './helpers/browserFakes.ts';

const record = (id: string, extra: Partial<ProjectRecord> = {}): ProjectRecord => {
  const seed = createSeedProject();
  const pages = Object.fromEntries(Object.entries(seed.pages).map(([pid, page]) => [pid, { ...page, projectId: id }]));
  return {
    ...seed.project,
    id,
    name: id,
    pages,
    boards: seed.boards,
    nodes: {},
    edges: {},
    location: { kind: 'draft' },
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  } as ProjectRecord;
};

const imageNode = (id: string, assetId: string, pageId: string) => ({
  id,
  type: 'image',
  pageId,
  position: { x: 0, y: 0 },
  data: { label: '', assetId },
});

describe('#175 Workspace row actions', () => {
  let tabs: ProjectTabs;
  let files: ProjectFiles;
  let saveHandles: FakeFileHandle[];

  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.settings.clear();
    await db.assets.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    saveHandles = [];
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
      showSaveFilePicker: async () => {
        const handle = saveHandles.shift();
        if (!handle) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        return handle;
      },
      pickFileWithInput: async () => null,
      download: () => {},
      notify: () => {},
    });
  });

  afterEach(() => {
    files.dispose();
    tabs.dispose();
  });

  // ---------------------------------------------------------------- Duplicate

  it('Duplicate makes a new draft named "… copy" with its own copies of the images', async () => {
    const original = record('orig', { name: 'Ideas', description: 'notes', location: { kind: 'file', fileName: 'Ideas.neuro.json' } });
    const pageId = Object.keys(original.pages)[0];
    original.nodes = { img: imageNode('img', 'asset-1', pageId) } as unknown as ProjectRecord['nodes'];
    await repositoryFor(db).save(original);
    await saveAsset({ id: 'asset-1', projectId: 'orig', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: 1 }, db);

    const copyId = await duplicateProject(db, 'orig');

    const copy = (await repositoryFor(db).load(copyId!))!;
    expect(copyId).not.toBe('orig');
    expect(copy).toMatchObject({ name: 'Ideas copy', description: 'notes', location: { kind: 'draft' } });
    expect(Object.values(copy.pages).every((page) => page.projectId === copyId)).toBe(true);
    const copiedAssetId = copy.nodes.img.data.assetId as string;
    expect(copiedAssetId).not.toBe('asset-1');
    expect(await getAsset(copiedAssetId, openProjectId(), db)).toMatchObject({ projectId: copyId, dataUrl: 'data:image/png;base64,AA==' });

    // The original is untouched, and deleting it does not take the copy's images along.
    expect((await repositoryFor(db).load('orig'))!.nodes.img.data.assetId).toBe('asset-1');
    await tabs.deleteProject('orig');
    expect(await getAsset(copiedAssetId, openProjectId(), db)).toBeDefined();
  });

  it('Duplicate of a project that is gone does nothing', async () => {
    expect(await duplicateProject(db, 'missing')).toBeNull();
  });

  // ---------------------------------------------------------------- Save as

  it('Save as on a file project that is not open writes it to the new file, which becomes its master copy', async () => {
    const oldHandle = new FakeFileHandle('Old.neuro.json');
    await repositoryFor(db).save(record('file-proj', { name: 'Old', location: { kind: 'file', fileName: oldHandle.name, handle: oldHandle } }));
    const newHandle = new FakeFileHandle('New name.neuro.json');
    saveHandles.push(newHandle);

    expect(await files.saveAs('file-proj')).toBe('saved');
    expect(importProjectFromJson(newHandle.content).id).toBe('file-proj');
    expect(await repositoryFor(db).load('file-proj')).toMatchObject({
      name: 'New name',
      location: { kind: 'file', fileName: 'New name.neuro.json' },
    });
    expect(oldHandle.writes).toBe(0);
  });

  it('Save as on the file project open here moves it to the new file', async () => {
    const oldHandle = new FakeFileHandle('Here.neuro.json');
    saveHandles.push(oldHandle);
    await files.save();
    const newHandle = new FakeFileHandle('Elsewhere.neuro.json');
    saveHandles.push(newHandle);

    expect(await files.saveAs(useProjectStore.getState().project.id)).toBe('saved');
    expect(useProjectStore.getState().project.name).toBe('Elsewhere');
    expect(useProjectStore.getState().projectLocation).toMatchObject({ kind: 'file', fileName: 'Elsewhere.neuro.json' });
    expect(importProjectFromJson(newHandle.content).id).toBe(useProjectStore.getState().project.id);
  });

  // ---------------------------------------------------------------- Edit details

  it('editing the description of a file project that is not open updates it and its file', async () => {
    const handle = new FakeFileHandle('Notes.neuro.json');
    await repositoryFor(db).save(record('notes', { name: 'Notes', location: { kind: 'file', fileName: handle.name, handle } }));

    expect(await files.updateDetails('notes', { description: 'new description' })).toBe(true);
    expect((await repositoryFor(db).load('notes'))?.description).toBe('new description');
    expect(importProjectFromJson(handle.content).project.description).toBe('new description');
  });

  it('renaming a draft that is not open', async () => {
    await repositoryFor(db).save(record('a-draft', { name: 'Before' }));
    expect(await files.updateDetails('a-draft', { name: 'After' })).toBe(true);
    expect((await repositoryFor(db).load('a-draft'))?.name).toBe('After');
  });

  it('a file project cannot be renamed in the app (#173)', async () => {
    const handle = new FakeFileHandle('Fixed.neuro.json');
    await repositoryFor(db).save(record('fixed', { name: 'Fixed', location: { kind: 'file', fileName: handle.name, handle } }));
    expect(await files.updateDetails('fixed', { name: 'Other' })).toBe(false);
    expect((await repositoryFor(db).load('fixed'))?.name).toBe('Fixed');
  });

  it('editing the project open here changes it in this tab', async () => {
    const id = useProjectStore.getState().project.id;
    expect(await files.updateDetails(id, { name: 'Renamed draft', description: 'here' })).toBe(true);
    expect(useProjectStore.getState().project).toMatchObject({ name: 'Renamed draft', description: 'here' });
    // Stored right away, so the Workspace lists it.
    expect(await repositoryFor(db).load(id)).toMatchObject({ name: 'Renamed draft', description: 'here' });
  });

  it('#178 a description that could not be written to its file is reported as not saved', async () => {
    const handle = new FakeFileHandle('Locked.neuro.json');
    handle.permission = 'prompt';
    handle.grantOnRequest = 'denied';
    await repositoryFor(db).save(record('locked', { name: 'Locked', location: { kind: 'file', fileName: handle.name, handle } }));

    expect(await files.updateDetails('locked', { description: 'not written' })).toBe(false);
    expect(handle.writes).toBe(0);
  });

  it('#178 Duplicate of the project open here includes its latest, not yet auto-saved edit', async () => {
    const id = useProjectStore.getState().project.id;
    useProjectStore.getState().addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'just typed' } });

    const copyId = await duplicateProject(db, id, useProjectStore);
    const copy = (await repositoryFor(db).load(copyId!))!;
    expect(Object.values(copy.nodes).some((n) => n.data?.label === 'just typed')).toBe(true);
  });
});

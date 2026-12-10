/**
 * #124 / #172 — The project open in this tab can be deleted. This tab then has no project open:
 * its auto-save stops (so the deleted project is never written back) until the user creates or
 * opens another project from the Workspace window.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, repositoryFor, saveProjectToDb } from '../src/db/index.ts';
import { openTab, closeTab } from './helpers/workspaceTab.ts';

const pastAutoSave = () => new Promise((resolve) => setTimeout(resolve, 650));

describe('#172 deleting the open project', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    useProjectStore.getState().createProject('Other');
    await saveProjectToDb(useProjectStore.getState(), db);
  });

  afterEach(() => closeTab());

  it('deletes it, and an edit made afterwards does not write it back', async () => {
    const { tabs, record } = await openTab(db);
    const openId = record!.id;

    expect(await tabs.deleteProject(openId)).toBe('deleted-open');
    expect(tabs.getStatus()).toEqual({ kind: 'no-project' });

    useProjectStore.getState().addPage('an edit after deleting');
    await pastAutoSave();
    expect(await repositoryFor(db).load(openId)).toBeNull();
  });

  it('opening another project afterwards works as usual', async () => {
    const { tabs, record } = await openTab(db);
    const other = (await repositoryFor(db).list()).find((s) => s.id !== record!.id)!;

    const pagesBefore = Object.keys((await repositoryFor(db).load(other.id))!.pages).length;
    await tabs.deleteProject(record!.id);
    expect(await tabs.openProject(other.id)).toEqual({ status: 'editing', projectId: other.id });

    useProjectStore.getState().addPage('edit in the other project');
    await pastAutoSave();
    expect(Object.keys((await repositoryFor(db).load(other.id))!.pages)).toHaveLength(pagesBefore + 1);
  });

  it('creating a project afterwards works as usual', async () => {
    const { tabs, record } = await openTab(db);

    await tabs.deleteProject(record!.id);
    const created = await tabs.createProject('untitled');
    expect(tabs.getStatus()).toEqual({ kind: 'editing', projectId: created });
  });

  it('a project that is not open here is deleted and this tab keeps editing', async () => {
    const { tabs, record } = await openTab(db);
    const other = (await repositoryFor(db).list()).find((s) => s.id !== record!.id)!;

    expect(await tabs.deleteProject(other.id)).toBe('deleted');
    expect(await repositoryFor(db).load(other.id)).toBeNull();
    expect(tabs.getStatus()).toEqual({ kind: 'editing', projectId: record!.id });
  });

  it('the store alone still refuses to delete the open project (no controller to stop auto-save)', async () => {
    const { record } = await openTab(db);
    expect(await useProjectStore.getState().deleteProject(record!.id)).toBe(false);
  });
});

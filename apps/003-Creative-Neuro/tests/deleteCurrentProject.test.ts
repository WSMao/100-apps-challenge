/**
 * #124 — The project open in this tab cannot be deleted (decision A): deleting it would be undone by
 * this tab's own auto-save. Switch to another project first.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, repositoryFor, saveProjectToDb } from '../src/db/index.ts';
import { openTab, closeTab } from './helpers/workspaceTab.ts';

describe('#124 deleting the open project', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    useProjectStore.getState().createProject('Other');
    await saveProjectToDb(useProjectStore.getState(), db);
  });

  afterEach(() => closeTab());

  it('refuses to delete the project open in this tab, and keeps it stored', async () => {
    const { record } = await openTab(db);
    const openId = record!.id;

    expect(await useProjectStore.getState().deleteProject(openId)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 650)); // past the auto-save debounce
    expect(await repositoryFor(db).load(openId)).not.toBeNull();
    expect(useProjectStore.getState().project.id).toBe(openId);
  });

  it('still deletes a project that is not open here', async () => {
    const { record } = await openTab(db);
    const other = (await repositoryFor(db).list()).find((s) => s.id !== record!.id)!;

    expect(await useProjectStore.getState().deleteProject(other.id)).toBe(true);
    expect(await repositoryFor(db).load(other.id)).toBeNull();
  });
});

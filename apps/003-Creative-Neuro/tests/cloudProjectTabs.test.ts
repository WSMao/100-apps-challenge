/**
 * #320 — Creating, auto-saving, reopening and deleting a cloud project through the tab controller
 * (the same path as the Workspace), with the fake cloud database.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, flushAutoSave, registerCloudRepository, repositoryFor } from '../src/db/index.ts';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { openTab, closeTab } from './helpers/workspaceTab.ts';

describe('#320 cloud projects in the Workspace flow', () => {
  let database: CreativeNeuroDB;
  let cloudStorage = createMemoryCloudStorage();

  beforeEach(() => {
    database = new CreativeNeuroDB();
    cloudStorage = createMemoryCloudStorage();
    registerCloudRepository(
      createCloudProjectRepository(createFakeCloudRows({ storage: cloudStorage, currentUserId: () => 'alice' }))
    );
  });
  afterEach(() => {
    closeTab();
    registerCloudRepository(null);
  });

  it('a new cloud project is saved to the cloud at once, listed as cloud, and survives a fresh start', async () => {
    const { tabs } = await openTab(database);
    const id = await tabs.createCloudProject('Plans');

    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'cloud' });
    expect(await database.projects.get(id)).toBeUndefined(); // not in IndexedDB
    const listed = (await repositoryFor(database).list()).find((s) => s.id === id);
    expect(listed).toMatchObject({ name: 'Plans', locationKind: 'cloud' });

    // "Another device": a new database, same account.
    const otherDevice = new CreativeNeuroDB();
    expect((await repositoryFor(otherDevice).load(id))?.name).toBe('Plans');
  });

  it('edits are auto-saved to the cloud', async () => {
    const { tabs } = await openTab(database);
    const id = await tabs.createCloudProject('Plans');
    useProjectStore.getState().setProjectDetails({ description: 'edited' });
    await flushAutoSave(useProjectStore, database);
    expect((await repositoryFor(new CreativeNeuroDB()).load(id))?.description).toBe('edited');
  });

  it('opens a cloud project by link in a fresh tab', async () => {
    const { tabs } = await openTab(database);
    const id = await tabs.createCloudProject('Plans');
    closeTab();
    await openTab(database, `file:///app/index.html?project=${id}`);
    expect(useProjectStore.getState().project.id).toBe(id);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'cloud' });
  });

  it('deletes a cloud project through the normal delete flow', async () => {
    const { tabs } = await openTab(database);
    const id = await tabs.createCloudProject('Plans');
    await tabs.createProject('other'); // leave it, so the cloud project is not the open one
    await tabs.deleteProject(id);
    expect((await repositoryFor(database).list()).map((s) => s.id)).not.toContain(id);
    expect(await repositoryFor(database).load(id)).toBeNull();
  });
});

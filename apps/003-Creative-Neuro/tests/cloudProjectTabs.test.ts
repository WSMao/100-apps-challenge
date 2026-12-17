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
import { createProjectFiles } from '../src/workspace/projectFiles.ts';
import { saveProblem } from '../src/db/storageHealth.ts';
import { storageNotices } from '../src/workspace/storageNotices.ts';
import { messages } from '../src/i18n/index.ts';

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

  it('a failed cloud save is reported as a cloud problem, not as a full browser storage', async () => {
    saveProblem.set(null);
    const { tabs } = await openTab(database);
    await tabs.createCloudProject('Plans');
    registerCloudRepository(
      createCloudProjectRepository(createFakeCloudRows({ storage: cloudStorage, currentUserId: () => null })) // signed out
    );
    useProjectStore.getState().setProjectDetails({ description: 'offline edit' });
    await flushAutoSave(useProjectStore, database);

    expect(saveProblem.get()).toEqual({ reason: 'cloud' });
    const [notice] = storageNotices({ persistent: true, saveProblem: saveProblem.get(), unavailableDismissed: false });
    expect(notice.text).toBe(messages().files.cloudSaveFailed);
    expect(notice.action).not.toBe('save-as-file'); // a cloud project has no browser copy to save as a file
    saveProblem.set(null);
  });

  it('⌘S on a cloud project does not turn it into a local file: it is already saved to the cloud', async () => {
    const { tabs } = await openTab(database);
    const id = await tabs.createCloudProject('Plans');
    let pickerAsked = false;
    const messagesShown: string[] = [];
    const files = createProjectFiles(useProjectStore, database, tabs, {
      showSaveFilePicker: async () => {
        pickerAsked = true;
        throw new Error('must not ask for a file');
      },
      showOpenFilePicker: undefined,
      pickFileWithInput: async () => null,
      download: () => {},
      notify: (message) => messagesShown.push(message),
    });
    useProjectStore.getState().setProjectDetails({ description: 'edited' });
    expect(await files.save()).toBe('saved');
    expect(pickerAsked).toBe(false);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'cloud' });
    expect((await repositoryFor(new CreativeNeuroDB()).load(id))?.description).toBe('edited');
    files.dispose();
  });
});

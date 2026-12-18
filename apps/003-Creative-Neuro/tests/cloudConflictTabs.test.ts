/**
 * #325 — What a tab does when the cloud has a newer version of its project (ADR-0008 extended to the
 * cloud, ADR-0010 points 4 and 5). Written after the tab code (honest note in the ticket report); fakes only at
 * the boundaries: cloud database, network, timers, browser focus/channel/locks.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, flushAutoSave, registerCloudRepository } from '../src/db/index.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import { registerCloudSync } from '../src/cloud/cloudSync.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { conflictNotice } from '../src/workspace/conflictNotice.ts';
import { FakeChannelHub, FakeLockManager } from './helpers/browserFakes.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const temporal = () =>
  (useProjectStore as unknown as { temporal: { getState: () => { pastStates: unknown[] } } }).temporal.getState();

describe('#325 a tab whose cloud project changed elsewhere', () => {
  let database: CreativeNeuroDB;
  let storage = createMemoryCloudStorage();
  let network = createFakeNetwork(true);
  let focusListeners: Array<(focused: boolean) => void> = [];
  let tabs: ProjectTabs | null = null;
  let ids = 0;

  const alice = () => createFakeCloudRows({ storage, currentUserId: () => 'alice' });
  const otherDeviceRenames = async (id: string, description: string) => {
    const row = (await alice().get(id))!;
    await alice().updateIfVersion({ ...row, description, data: { ...row.data, description } }, row.version);
  };
  const focusTab = async () => {
    focusListeners.forEach((l) => l(true));
    await new Promise((r) => setTimeout(r, 20));
  };
  const openCloudTab = async () => {
    tabs = createProjectTabs(useProjectStore, database, {
      locks: new FakeLockManager(),
      channel: new FakeChannelHub().channel(),
      getUrl: () => new URL('file:///app/index.html'),
      replaceUrl: () => {},
      hasFocus: () => true,
      onFocusChange: (l) => focusListeners.push(l),
      notify: () => {},
    });
    return tabs;
  };

  beforeEach(() => {
    database = new CreativeNeuroDB();
    storage = createMemoryCloudStorage();
    network = createFakeNetwork(true);
    focusListeners = [];
    ids = 0;
    conflictNotice.set(null);
    const repository = createSyncedCloudRepository({
      rows: alice(), database, network, timers: createManualTimers(), currentUserId: () => 'alice', newId: () => `copy-${++ids}`,
    });
    registerCloudRepository(repository);
    registerCloudSync(repository.sync);
  });
  afterEach(() => {
    tabs?.dispose();
    tabs = null;
    registerCloudRepository(null);
    registerCloudSync(null);
  });

  it('no local edits, cloud newer: gaining focus reloads the latest version and clears Undo', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    useProjectStore.getState().addPage('local edit');
    await flushAutoSave(useProjectStore, database);
    expect(temporal().pastStates.length).toBeGreaterThan(0);

    await otherDeviceRenames(id, 'from another device');
    await focusTab();
    expect(useProjectStore.getState().project.description).toBe('from another device');
    expect(temporal().pastStates.length).toBe(0);
    expect(conflictNotice.get()).toBeNull(); // nothing conflicted
  });

  it('cloud unchanged: gaining focus reloads nothing and keeps Undo', async () => {
    const t = await openCloudTab();
    await t.createCloudProject('Plans');
    useProjectStore.getState().addPage('local edit');
    await flushAutoSave(useProjectStore, database);
    const project = useProjectStore.getState().project;
    const before = temporal().pastStates.length;
    expect(before).toBeGreaterThan(0);
    await focusTab();
    expect(temporal().pastStates.length).toBe(before);
    expect(useProjectStore.getState().project).toBe(project);
  });

  it('offline edits meet a newer cloud on reconnect: the tab shows the cloud version, the copy holds the edits, the user is told', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    network.set(false);
    useProjectStore.getState().setProjectDetails({ description: 'my offline edit' });
    await flushAutoSave(useProjectStore, database);
    await otherDeviceRenames(id, 'from another device');
    network.set(true);
    await new Promise((r) => setTimeout(r, 50));

    expect(useProjectStore.getState().project.id).toBe(id);
    expect(useProjectStore.getState().project.description).toBe('from another device');
    expect(temporal().pastStates.length).toBe(0);
    const notice = conflictNotice.get();
    expect(notice).toMatchObject({ reason: 'newer-cloud', originalId: id, copyId: 'copy-1' });
    expect((await alice().get('copy-1'))?.data.description).toBe('my offline edit'); // both sides kept
    expect((await alice().get(id))?.data.description).toBe('from another device');

    await t.openProject('copy-1'); // the way to open the conflict copy
    expect(useProjectStore.getState().project.description).toBe('my offline edit');
  });

  it('the project vanished from the cloud: the tab carries on with the copy that holds its edits', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    network.set(false);
    useProjectStore.getState().setProjectDetails({ description: 'my offline edit' });
    await flushAutoSave(useProjectStore, database);
    await alice().remove(id);
    network.set(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(useProjectStore.getState().project.id).toBe('copy-1');
    expect(useProjectStore.getState().project.description).toBe('my offline edit');
    expect(conflictNotice.get()).toMatchObject({ reason: 'orphaned', copyId: 'copy-1' });
    expect(await alice().get(id)).toBeNull();
  });
});

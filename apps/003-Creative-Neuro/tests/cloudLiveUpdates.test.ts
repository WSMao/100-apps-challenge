/**
 * #331 — An open, visible cloud project tab sees changes made elsewhere without the user clicking back
 * into it. Fakes only at the boundaries: cloud database, network, timers (interval), page visibility.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, flushAutoSave, registerCloudRepository } from '../src/db/index.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import { CLOUD_POLL_INTERVAL_MS, registerCloudSync } from '../src/cloud/cloudSync.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { conflictNotice } from '../src/workspace/conflictNotice.ts';
import { FakeChannelHub, FakeLockManager } from './helpers/browserFakes.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const temporal = () =>
  (useProjectStore as unknown as { temporal: { getState: () => { pastStates: unknown[] } } }).temporal.getState();

/** A manual interval and a visibility switch standing in for the browser. */
function createFakePage() {
  let visible = true;
  const visibilityListeners = new Set<() => void>();
  const intervals = new Map<number, { fn: () => void; ms: number }>();
  let nextId = 1;
  return {
    env: {
      isVisible: () => visible,
      onVisibilityChange(listener: () => void) {
        visibilityListeners.add(listener);
        return () => visibilityListeners.delete(listener);
      },
      setInterval(fn: () => void, ms: number) {
        const id = nextId++;
        intervals.set(id, { fn, ms });
        return id;
      },
      clearInterval(handle: unknown) {
        intervals.delete(handle as number);
      },
    },
    setVisible(next: boolean) {
      visible = next;
      visibilityListeners.forEach((l) => l());
    },
    running: () => intervals.size,
    intervalMs: () => [...intervals.values()][0]?.ms,
    /** One interval period passes (a real browser skips nothing; a hidden page has no interval at all). */
    async tick() {
      [...intervals.values()].forEach(({ fn }) => fn());
      await new Promise((r) => setTimeout(r, 30));
    },
  };
}

describe('#331 live cloud updates in a visible tab', () => {
  let database: CreativeNeuroDB;
  let storage = createMemoryCloudStorage();
  let network = createFakeNetwork(true);
  let page = createFakePage();
  let tabs: ProjectTabs | null = null;
  let calls = { get: 0, getVersion: 0 };
  let ids = 0;

  const alice = () => createFakeCloudRows({ storage, currentUserId: () => 'alice' });
  const counted = (rows: CloudProjectRows): CloudProjectRows => ({
    ...rows,
    get: async (id) => (calls.get++, rows.get(id)),
    getVersion: async (id) => (calls.getVersion++, rows.getVersion(id)),
  });
  const otherDeviceRenames = async (id: string, description: string) => {
    const row = (await alice().get(id))!;
    await alice().updateIfVersion({ ...row, description, data: { ...row.data, description } }, row.version);
  };
  const openCloudTab = async () => {
    tabs = createProjectTabs(useProjectStore, database, {
      locks: new FakeLockManager(),
      channel: new FakeChannelHub().channel(),
      getUrl: () => new URL('file:///app/index.html'),
      replaceUrl: () => {},
      hasFocus: () => true,
      onFocusChange: () => {},
      notify: () => {},
      livePolling: page.env,
    });
    return tabs;
  };

  beforeEach(() => {
    database = new CreativeNeuroDB();
    storage = createMemoryCloudStorage();
    network = createFakeNetwork(true);
    page = createFakePage();
    calls = { get: 0, getVersion: 0 };
    ids = 0;
    conflictNotice.set(null);
    const repository = createSyncedCloudRepository({
      rows: counted(alice()), database, network, timers: createManualTimers(), currentUserId: () => 'alice', newId: () => `copy-${++ids}`,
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

  it('content changed on another device appears in the visible tab on the next check, and Undo is cleared', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    useProjectStore.getState().addPage('local edit');
    await flushAutoSave(useProjectStore, database);
    expect(temporal().pastStates.length).toBeGreaterThan(0);

    await otherDeviceRenames(id, 'from the external AI');
    await page.tick();

    expect(useProjectStore.getState().project.description).toBe('from the external AI');
    expect(temporal().pastStates.length).toBe(0);
    expect(conflictNotice.get()).toBeNull();
  });

  it('checks every few seconds, with the interval defined in one place', async () => {
    await (await openCloudTab()).createCloudProject('Plans');
    expect(page.intervalMs()).toBe(CLOUD_POLL_INTERVAL_MS);
    expect(CLOUD_POLL_INTERVAL_MS).toBeGreaterThanOrEqual(2000);
    expect(CLOUD_POLL_INTERVAL_MS).toBeLessThanOrEqual(10000);
  });

  it('a check compares only the version number: nothing changed means no project is downloaded', async () => {
    await (await openCloudTab()).createCloudProject('Plans');
    const project = useProjectStore.getState().project;
    calls = { get: 0, getVersion: 0 };
    await page.tick();
    await page.tick();
    expect(calls.getVersion).toBe(2);
    expect(calls.get).toBe(0);
    expect(useProjectStore.getState().project).toBe(project);
  });

  it('the project is downloaded only once, when the version is newer', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    await otherDeviceRenames(id, 'changed');
    calls = { get: 0, getVersion: 0 };
    await page.tick();
    expect(calls.get).toBe(1);
    await page.tick();
    expect(calls.get).toBe(1);
  });

  it('a hidden page runs no checks; the tab catches up when it is visible again', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    page.setVisible(false);
    expect(page.running()).toBe(0);
    await otherDeviceRenames(id, 'while hidden');
    calls = { get: 0, getVersion: 0 };
    await page.tick();
    expect(calls.getVersion).toBe(0);

    page.setVisible(true);
    expect(page.running()).toBe(1);
    await page.tick();
    expect(useProjectStore.getState().project.description).toBe('while hidden');
  });

  it('offline: no check is made; once the connection is back the change shows up', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    network.set(false);
    await otherDeviceRenames(id, 'while offline');
    calls = { get: 0, getVersion: 0 };
    await page.tick();
    expect(calls).toEqual({ get: 0, getVersion: 0 });
    expect(useProjectStore.getState().project.description).not.toBe('while offline');

    network.set(true);
    await page.tick();
    expect(useProjectStore.getState().project.description).toBe('while offline');
  });

  it('unsynced local edits meeting a newer cloud: the Epic 07 conflict copy keeps both sides', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    network.set(false);
    useProjectStore.getState().setProjectDetails({ description: 'my offline edit' });
    await flushAutoSave(useProjectStore, database);
    await otherDeviceRenames(id, 'from another device');
    network.set(true);
    await page.tick();
    await page.tick();

    expect(useProjectStore.getState().project.description).toBe('from another device');
    expect(conflictNotice.get()).toMatchObject({ reason: 'newer-cloud', originalId: id, copyId: 'copy-1' });
    expect((await alice().get('copy-1'))?.data.description).toBe('my offline edit');
  });

  it('a cloud project deleted elsewhere is noticed by the check and the tab stops editing it', async () => {
    const t = await openCloudTab();
    const id = await t.createCloudProject('Plans');
    await alice().remove(id);
    await page.tick();
    expect(useProjectStore.getState().project.id).not.toBe(id);
  });

  it('a local (not cloud) project is never checked', async () => {
    const t = await openCloudTab();
    await t.createProject('Local');
    calls = { get: 0, getVersion: 0 };
    await page.tick();
    expect(calls).toEqual({ get: 0, getVersion: 0 });
  });
});

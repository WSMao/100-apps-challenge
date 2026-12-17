/**
 * Review fix (#275): a cloud project deleted on another device must stay deleted. The tab that still
 * has it open stops editing it (ADR-0008 "deleted elsewhere"), and no later save recreates the row.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, flushAutoSave, registerCloudRepository } from '../src/db/index.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { createSyncedCloudRepository } from '../src/cloud/syncedCloudRepository.ts';
import { registerCloudSync } from '../src/cloud/cloudSync.ts';
import { createProjectTabs, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { messages } from '../src/i18n/index.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';
import { FakeChannelHub, FakeLockManager } from './helpers/browserFakes.ts';
import { createFakeNetwork, createManualTimers } from './helpers/cloudSyncFakes.ts';

const record = (id: string, name: string): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location: { kind: 'cloud' } };
};

describe('a cloud project deleted on another device', () => {
  let database: CreativeNeuroDB;
  let storage = createMemoryCloudStorage();
  let tabs: ProjectTabs | null = null;
  let focusListeners: Array<(focused: boolean) => void> = [];
  let notices: string[] = [];
  const alice = () => createFakeCloudRows({ storage, currentUserId: () => 'alice' });
  const makeRepo = () =>
    createSyncedCloudRepository({ rows: alice(), database, network: createFakeNetwork(true), timers: createManualTimers(), currentUserId: () => 'alice' });

  beforeEach(() => {
    database = new CreativeNeuroDB();
    storage = createMemoryCloudStorage();
    focusListeners = [];
    notices = [];
  });
  afterEach(() => {
    tabs?.dispose();
    tabs = null;
    registerCloudRepository(null);
    registerCloudSync(null);
  });

  it('the repository never inserts again an id that was synced before (no recreation by a late save)', async () => {
    const repo = makeRepo();
    await repo.save(record('c1', 'Alpha'));
    await alice().remove('c1'); // deleted on another device
    expect(await repo.sync.refreshFromCloud('c1')).toBeNull();
    await repo.save(record('c1', 'Alpha edited')).catch(() => undefined);
    await repo.sync.whenIdle();
    expect(await alice().get('c1')).toBeNull();
  });

  it('the tab stops editing the deleted project, tells the user, opens another project, and nothing is recreated', async () => {
    const repo = makeRepo();
    registerCloudRepository(repo);
    registerCloudSync(repo.sync);
    tabs = createProjectTabs(useProjectStore, database, {
      locks: new FakeLockManager(),
      channel: new FakeChannelHub().channel(),
      getUrl: () => new URL('file:///app/index.html'),
      replaceUrl: () => {},
      hasFocus: () => true,
      onFocusChange: (l) => focusListeners.push(l),
      notify: (text) => notices.push(text),
    });
    const id = await tabs.createCloudProject('Plans');
    await alice().remove(id);
    focusListeners.forEach((l) => l(true));
    await new Promise((r) => setTimeout(r, 30));

    expect(notices).toContain(messages().files.deletedElsewhere);
    expect(useProjectStore.getState().project.id).not.toBe(id);
    useProjectStore.getState().setProjectDetails({ description: 'typing after the project vanished' });
    await flushAutoSave(useProjectStore, database);
    await repo.sync.whenIdle();
    expect(await alice().get(id)).toBeNull();
    expect((await database.cloudCache.get(id))?.dirty ?? false).toBe(false);
  });
});

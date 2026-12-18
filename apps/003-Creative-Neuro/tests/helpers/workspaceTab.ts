/**
 * Opens the workspace the way a new browser tab does (seed on first launch, then the tab's
 * project), standing in for a cold start. Only one simulated tab is alive at a time.
 */

import { useProjectStore } from '../../src/store/projectStore.ts';
import { ensureSeeded, repositoryFor, type CreativeNeuroDB, type ProjectRecord } from '../../src/db/index.ts';
import { createProjectTabs, type ProjectTabs } from '../../src/workspace/projectTabs.ts';
import { FakeChannelHub, FakeLockManager } from './browserFakes.ts';

let current: ProjectTabs | null = null;

export async function openTab(
  database: CreativeNeuroDB,
  url = 'file:///app/index.html'
): Promise<{ tabs: ProjectTabs; record: ProjectRecord | null; address: () => URL }> {
  closeTab();
  await ensureSeeded(database);
  let href = new URL(url);
  const tabs = createProjectTabs(useProjectStore, database, {
    locks: new FakeLockManager(),
    channel: new FakeChannelHub().channel(),
    getUrl: () => new URL(href),
    replaceUrl: (next) => {
      href = new URL(next);
    },
    hasFocus: () => true,
    onFocusChange: () => {},
    notify: () => {},
  });
  current = tabs;
  await tabs.openInitialProject();
  const record = await repositoryFor(database).load(useProjectStore.getState().project.id);
  return { tabs, record, address: () => new URL(href) };
}

/** Closes the simulated tab: releases its lock and stops its auto-save. */
export function closeTab(): void {
  current?.dispose();
  current = null;
}

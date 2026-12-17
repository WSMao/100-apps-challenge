/**
 * #322 — Links to a cloud project or one of its Pages: building them, landing on the Page, the
 * "not found or no permission" notice, and no shareable link for local projects.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, registerCloudRepository, flushAutoSave } from '../src/db/index.ts';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { openTab, closeTab } from './helpers/workspaceTab.ts';
import { shareableLink, linkNotice, clearLinkNotice } from '../src/workspace/cloudLinks.ts';
import { messages } from '../src/i18n/index.ts';

const BASE = 'https://app.example/index.html';

describe('#322 cloud links', () => {
  let database: CreativeNeuroDB;
  let storage = createMemoryCloudStorage();
  let user = 'alice';

  beforeEach(() => {
    database = new CreativeNeuroDB();
    storage = createMemoryCloudStorage();
    user = 'alice';
    registerCloudRepository(createCloudProjectRepository(createFakeCloudRows({ storage, currentUserId: () => user })));
    clearLinkNotice();
  });
  afterEach(() => {
    closeTab();
    registerCloudRepository(null);
  });

  const makeCloudProjectWithTwoPages = async () => {
    const { tabs } = await openTab(database, BASE);
    const id = await tabs.createCloudProject('Plans');
    useProjectStore.getState().addPage();
    const pageIds = useProjectStore.getState().project.pageIds;
    await flushAutoSave(useProjectStore, database);
    return { id, pageIds };
  };

  it('a Page link names the project and the Page; a project link only the project', () => {
    expect(shareableLink(new URL(BASE), 'p1', 'pg2')).toBe(`${BASE}?project=p1&page=pg2`);
    expect(shareableLink(new URL(`${BASE}?x=1#h`), 'p1')).toBe(`${BASE}?project=p1`);
  });

  it('opening a Page link lands on that Page', async () => {
    const { id, pageIds } = await makeCloudProjectWithTwoPages();
    closeTab();
    await openTab(database, `${BASE}?project=${id}&page=${pageIds[1]}`);
    expect(useProjectStore.getState().activePageId).toBe(pageIds[1]);
    expect(linkNotice.get()).toBeNull();
  });

  it('a deleted Page opens the first Page and says the Page was not found', async () => {
    const { id, pageIds } = await makeCloudProjectWithTwoPages();
    closeTab();
    await openTab(database, `${BASE}?project=${id}&page=gone`);
    expect(useProjectStore.getState().activePageId).toBe(pageIds[0]);
    expect(linkNotice.get()).toEqual({ kind: 'page-missing' });
  });

  it("someone else's project and a project that does not exist give the same notice", async () => {
    const { id } = await makeCloudProjectWithTwoPages();
    closeTab();
    user = 'bob';
    await openTab(database, `${BASE}?project=${id}`);
    const forOther = linkNotice.get();
    clearLinkNotice();
    closeTab();
    await openTab(database, `${BASE}?project=never-existed`);
    expect(forOther).toEqual({ kind: 'project-unavailable' });
    expect(linkNotice.get()).toEqual(forOther);
    expect(useProjectStore.getState().project.id).not.toBe(id);
    expect(messages().links.projectUnavailable).toMatch(/not found or no permission/i);
  });

  it('the address follows the Page the user switches to', async () => {
    const { tabs, address } = await openTab(database, BASE);
    const id = await tabs.createCloudProject('Plans');
    const second = useProjectStore.getState().addPage();
    expect(address().searchParams.get('project')).toBe(id);
    expect(address().searchParams.get('page')).toBe(second);
    const first = useProjectStore.getState().project.pageIds[0];
    useProjectStore.getState().setActivePage(first);
    expect(address().searchParams.get('page')).toBe(first);
  });
});

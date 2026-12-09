/**
 * #135 (revised by PR feedback, ADR-0008) — One project per tab, addressed by `?project=<id>`.
 * The same project may be open and editable in several tabs: a tab reloads the latest copy when it
 * gains focus after another tab saved it, and saves + announces its own edits when it loses focus.
 * Shared Web Locks only tell which tabs have which project open.
 *
 * Other tabs exist only at the browser boundary: a shared fake LockManager, a fake BroadcastChannel
 * hub, the shared IndexedDB, and focus events.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, repositoryFor, saveProjectToDb } from '../src/db/index.ts';
import {
  createProjectTabs,
  projectLockName,
  type ProjectTabs,
  type ProjectTabsEnv,
} from '../src/workspace/projectTabs.ts';
import { FakeChannelHub, FakeLockManager } from './helpers/browserFakes.ts';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const temporal = () =>
  (useProjectStore as unknown as { temporal: { getState: () => { pastStates: unknown[] } } }).temporal.getState();

describe('#135 projects in browser tabs', () => {
  let locks: FakeLockManager;
  let hub: FakeChannelHub;
  let url: URL;
  let focused: boolean;
  let focusListeners: Array<(focused: boolean) => void>;
  let messages: string[];
  let env: ProjectTabsEnv;
  let projectA: string;
  let projectB: string;
  let created: ProjectTabs[] = [];

  const makeTabs = () => {
    const tabs = createProjectTabs(useProjectStore, db, env);
    created.push(tabs);
    return tabs;
  };
  const setFocus = (next: boolean) => {
    focused = next;
    focusListeners.forEach((listener) => listener(next));
  };
  const repo = () => repositoryFor(db);

  /** Another tab edits `projectId` and saves it. */
  const otherTabSaves = async (projectId: string, pageTitle: string) => {
    const record = (await repo().load(projectId))!;
    const pageId = `page-from-other-tab-${Date.now()}`;
    const firstPage = Object.values(record.pages)[0];
    await repo().save({
      ...record,
      pages: { ...record.pages, [pageId]: { ...firstPage, id: pageId, title: pageTitle, name: pageTitle, nodeIds: [], edgeIds: [] } },
      pageIds: [...record.pageIds, pageId],
      updatedAt: Date.now(),
    });
    return pageId;
  };

  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    projectA = useProjectStore.getState().project.id;
    await saveProjectToDb(useProjectStore.getState(), db);
    projectB = useProjectStore.getState().createProject('Project B');
    await saveProjectToDb(useProjectStore.getState(), db); // lastActive = B

    locks = new FakeLockManager();
    hub = new FakeChannelHub();
    url = new URL('file:///app/index.html');
    focused = true;
    focusListeners = [];
    messages = [];
    env = {
      locks,
      channel: hub.channel(),
      getUrl: () => new URL(url),
      replaceUrl: (next) => {
        url = new URL(next);
      },
      hasFocus: () => focused,
      onFocusChange: (listener) => {
        focusListeners.push(listener);
      },
      notify: (message) => messages.push(message),
    };
  });

  afterEach(() => {
    created.forEach((tabs) => tabs.dispose());
    created = [];
  });

  // -------------------------------------------------------------------------
  // Opening
  // -------------------------------------------------------------------------

  it('opens the project named in the URL and registers it as open in this tab', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    expect((await tabs.openInitialProject()).status).toBe('editing');
    expect(useProjectStore.getState().project.id).toBe(projectA);
    expect(locks.holders(projectLockName(projectA))).toBe(1);
  });

  it('without a URL parameter opens the last active project and writes it into the URL', async () => {
    useProjectStore.getState().resetToSeed();
    const tabs = makeTabs();
    await tabs.openInitialProject();
    expect(useProjectStore.getState().project.id).toBe(projectB);
    expect(url.searchParams.get('project')).toBe(projectB);
  });

  it('opens and edits a project that is also open in another tab', async () => {
    locks.holdFromOtherTab(projectLockName(projectA));
    await flush();
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();

    expect((await tabs.openInitialProject()).status).toBe('editing');
    expect(useProjectStore.getState().project.id).toBe(projectA);
    expect(locks.holders(projectLockName(projectA))).toBe(2);
  });

  it('openProject moves the open-registration and the URL to the new project', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    await tabs.openProject(projectB);
    await flush();

    expect(useProjectStore.getState().project.id).toBe(projectB);
    expect(locks.holders(projectLockName(projectB))).toBe(1);
    expect(locks.holders(projectLockName(projectA))).toBe(0);
    expect(url.searchParams.get('project')).toBe(projectB);
  });

  it('createProject registers the new project and points the URL at it', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    const id = await tabs.createProject('Fresh');
    await flush();

    expect(useProjectStore.getState().project.id).toBe(id);
    expect(locks.holders(projectLockName(id))).toBe(1);
    expect(locks.holders(projectLockName(projectA))).toBe(0);
    expect(url.searchParams.get('project')).toBe(id);
  });

  it('follows a project loaded into the store another way (e.g. Import)', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();

    useProjectStore.getState().setProject((await repo().load(projectB))!);
    await flush();

    expect(url.searchParams.get('project')).toBe(projectB);
    expect(locks.holders(projectLockName(projectB))).toBe(1);
    expect(locks.holders(projectLockName(projectA))).toBe(0);
  });

  it('#137 knows whether this tab edited its project since opening it', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    expect(tabs.hasEditsSinceOpened()).toBe(false);

    useProjectStore.getState().addPage('an edit');
    expect(tabs.hasEditsSinceOpened()).toBe(true);

    await tabs.openProject(projectB);
    expect(tabs.hasEditsSinceOpened()).toBe(false);

    // Another tab's change, reloaded here on focus, is not this tab's edit.
    setFocus(false);
    await otherTabSaves(projectB, 'from elsewhere');
    hub.deliverFromOtherTab({ type: 'project-saved', projectId: projectB });
    setFocus(true);
    await flush();
    expect(tabs.hasEditsSinceOpened()).toBe(false);
  });

  it('otherTabsOpen tells whether any other tab has a project open', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    expect(await tabs.otherTabsOpen()).toBe(false);

    locks.holdFromOtherTab(projectLockName(projectB));
    await flush();
    expect(await tabs.otherTabsOpen()).toBe(true);
  });

  it('isOpenElsewhere counts other tabs only', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    expect(await tabs.isOpenElsewhere(projectA)).toBe(false);

    locks.holdFromOtherTab(projectLockName(projectA));
    locks.holdFromOtherTab(projectLockName(projectB));
    await flush();
    expect(await tabs.isOpenElsewhere(projectA)).toBe(true);
    expect(await tabs.isOpenElsewhere(projectB)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Keeping tabs in sync
  // -------------------------------------------------------------------------

  it('reloads the latest copy when the tab regains focus after another tab saved the project', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    setFocus(false);

    const pageId = await otherTabSaves(projectA, 'added in another tab');
    hub.deliverFromOtherTab({ type: 'project-saved', projectId: projectA });
    await flush();
    expect(useProjectStore.getState().pages[pageId]).toBeUndefined(); // not focused: no reload yet

    setFocus(true);
    await flush();
    expect(useProjectStore.getState().pages[pageId]?.title).toBe('added in another tab');
  });

  it('does not reload (and keeps undo) when nothing changed elsewhere', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    useProjectStore.getState().addPage('local edit');
    const project = useProjectStore.getState().project;
    expect(temporal().pastStates.length).toBeGreaterThan(0);

    setFocus(false);
    await flush();
    setFocus(true);
    await flush();
    expect(useProjectStore.getState().project).toBe(project);
    expect(temporal().pastStates.length).toBeGreaterThan(0);
  });

  it('a reload clears undo history, so undo cannot overwrite the other tab’s edit', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    useProjectStore.getState().addPage('local edit');
    setFocus(false);
    await otherTabSaves(projectA, 'elsewhere');
    hub.deliverFromOtherTab({ type: 'project-saved', projectId: projectA });
    setFocus(true);
    await flush();
    expect(temporal().pastStates.length).toBe(0);
  });

  it('does not write a stale copy while another tab has newer changes', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    setFocus(false);

    const pageId = await otherTabSaves(projectA, 'newer elsewhere');
    hub.deliverFromOtherTab({ type: 'project-saved', projectId: projectA });
    await flush();
    useProjectStore.getState().addPage('stray change in the background'); // e.g. a resize
    await wait(650); // longer than the auto-save debounce

    expect((await repo().load(projectA))?.pages[pageId]).toBeDefined();
  });

  it('#157 a background tab with a pending change does not overwrite a save another tab announced', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    setFocus(false);
    useProjectStore.getState().addPage('background change (e.g. a resize)'); // pending, not focused

    hub.deliverFromOtherTab({ type: 'project-saving', projectId: projectA });
    const pageId = await otherTabSaves(projectA, 'saved by the focused tab');
    await wait(650); // the background tab's debounce would have fired by now

    expect((await repo().load(projectA))?.pages[pageId]).toBeDefined();
  });

  it('#168 resumes auto-save when the tab that announced a save never finished it (crashed)', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    setFocus(false);
    hub.deliverFromOtherTab({ type: 'project-saving', projectId: projectA }); // ...and then it crashed

    setFocus(true);
    await wait(1600); // past the wait for the announced save
    const pageId = useProjectStore.getState().addPage('edited after the other tab crashed');
    await wait(650);
    expect((await repo().load(projectA))?.pages[pageId]).toBeDefined();
  });

  it('waits for a save the other tab announced before reloading on focus', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    setFocus(false);

    hub.deliverFromOtherTab({ type: 'project-saving', projectId: projectA });
    setFocus(true);
    await flush();
    const pageId = await otherTabSaves(projectA, 'arrived after focus');
    expect(useProjectStore.getState().pages[pageId]).toBeUndefined();

    hub.deliverFromOtherTab({ type: 'project-saved', projectId: projectA });
    await flush();
    expect(useProjectStore.getState().pages[pageId]).toBeDefined();
  });

  it('saves pending edits and announces them when the tab loses focus', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    const pageId = useProjectStore.getState().addPage('edited before switching');

    setFocus(false);
    await wait(20);
    expect(hub.sent).toContainEqual({ type: 'project-saving', projectId: projectA });
    expect(hub.sent).toContainEqual({ type: 'project-saved', projectId: projectA });
    expect((await repo().load(projectA))?.pages[pageId]).toBeDefined();
  });

  it('announces projects this tab deletes', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    await repo().delete(projectB);
    await flush();
    expect(hub.sent).toContainEqual({ type: 'project-deleted', projectId: projectB });
  });

  it('when its project was deleted in another tab, says so on focus and opens another project', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    setFocus(false);

    await repo().delete(projectA);
    hub.deliverFromOtherTab({ type: 'project-deleted', projectId: projectA });
    useProjectStore.getState().addPage('must not resurrect the deleted project');
    await wait(650);
    expect(await repo().load(projectA)).toBeNull();

    setFocus(true);
    await flush();
    await flush();
    expect(useProjectStore.getState().project.id).not.toBe(projectA);
    expect(messages).toContain('這個專案已在其他分頁刪除');
  });
});

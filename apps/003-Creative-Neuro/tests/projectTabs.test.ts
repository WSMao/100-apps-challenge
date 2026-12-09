/**
 * #135 — One project per browser tab, addressed by `?project=<id>`, with a Web Lock so a project
 * is editable in only one tab. Other tabs are represented only at the browser boundary:
 * a shared fake LockManager, a shared fake BroadcastChannel hub, and a fake URL.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, repositoryFor, saveProjectToDb } from '../src/db/index.ts';
import {
  createProjectTabs,
  projectLockName,
  type ProjectTabsEnv,
} from '../src/workspace/projectTabs.ts';
import { FakeLockManager, FakeChannelHub } from './helpers/browserFakes.ts';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// ---------------------------------------------------------------------------

describe('#135 project per tab with Web Locks', () => {
  let locks: FakeLockManager;
  let hub: FakeChannelHub;
  let url: URL;
  let focusCalls: number;
  let env: ProjectTabsEnv;
  let projectA: string;
  let projectB: string;

  let created: Array<{ dispose: () => void }> = [];
  const makeTabs = () => {
    const tabs = createProjectTabs(useProjectStore, db, env);
    created.push(tabs);
    return tabs;
  };

  afterEach(() => {
    created.forEach((tabs) => tabs.dispose());
    created = [];
  });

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
    focusCalls = 0;
    env = {
      locks,
      channel: hub.channel(),
      getUrl: () => new URL(url),
      replaceUrl: (next) => {
        url = new URL(next);
      },
      focusWindow: () => {
        focusCalls += 1;
      },
    };
  });

  it('opens the project named in the URL and locks it', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    const result = await tabs.openInitialProject();

    expect(result.status).toBe('editing');
    expect(useProjectStore.getState().project.id).toBe(projectA);
    expect(locks.isHeld(projectLockName(projectA))).toBe(true);
    expect(tabs.getStatus()).toEqual({ kind: 'editing', projectId: projectA });
  });

  it('without a URL parameter opens the last active project and writes it into the URL', async () => {
    useProjectStore.getState().resetToSeed(); // store currently shows something else
    const tabs = makeTabs();
    await tabs.openInitialProject();

    expect(useProjectStore.getState().project.id).toBe(projectB);
    expect(url.searchParams.get('project')).toBe(projectB);
  });

  it('without a URL parameter skips a project locked by another tab', async () => {
    locks.holdFromOtherTab(projectLockName(projectB));
    await flush();
    const tabs = makeTabs();
    await tabs.openInitialProject();

    expect(useProjectStore.getState().project.id).toBe(projectA);
    expect(url.searchParams.get('project')).toBe(projectA);
  });

  it('without a URL parameter opens a new draft when every project is locked elsewhere', async () => {
    locks.holdFromOtherTab(projectLockName(projectA));
    locks.holdFromOtherTab(projectLockName(projectB));
    await flush();
    const tabs = makeTabs();
    await tabs.openInitialProject();

    const opened = useProjectStore.getState().project.id;
    expect([projectA, projectB]).not.toContain(opened);
    expect(url.searchParams.get('project')).toBe(opened);
    expect(locks.isHeld(projectLockName(opened))).toBe(true);
  });

  it('blocks a URL project locked by another tab, then takes over when that tab closes', async () => {
    const releaseOther = locks.holdFromOtherTab(projectLockName(projectA));
    await flush();
    url.searchParams.set('project', projectA);
    useProjectStore.getState().resetToSeed();
    useProjectStore.getState().createProject('Unrelated');
    const before = useProjectStore.getState().project.id;

    const tabs = makeTabs();
    const opening = tabs.openInitialProject();
    await flush();
    expect(tabs.getStatus()).toMatchObject({ kind: 'blocked', projectId: projectA });
    expect(useProjectStore.getState().project.id).toBe(before);

    releaseOther();
    const result = await opening;
    expect(result.status).toBe('editing');
    expect(tabs.getStatus()).toEqual({ kind: 'editing', projectId: projectA });
    expect(useProjectStore.getState().project.id).toBe(projectA);
  });

  it('openProject refuses a project open in another tab and keeps the current one', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    locks.holdFromOtherTab(projectLockName(projectB));
    await flush();

    const result = await tabs.openProject(projectB);
    expect(result.status).toBe('open-elsewhere');
    expect(useProjectStore.getState().project.id).toBe(projectA);
    expect(locks.isHeld(projectLockName(projectA))).toBe(true);
    expect(url.searchParams.get('project')).toBe(projectA);
  });

  it('openProject moves the lock and the URL to the new project', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();

    const result = await tabs.openProject(projectB);
    await flush();
    expect(result.status).toBe('editing');
    expect(useProjectStore.getState().project.id).toBe(projectB);
    expect(locks.isHeld(projectLockName(projectB))).toBe(true);
    expect(locks.isHeld(projectLockName(projectA))).toBe(false);
    expect(url.searchParams.get('project')).toBe(projectB);
  });

  it('createProject locks the new project and points the URL at it', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();

    const id = await tabs.createProject('Fresh');
    await flush();
    expect(useProjectStore.getState().project.id).toBe(id);
    expect(locks.isHeld(projectLockName(id))).toBe(true);
    expect(locks.isHeld(projectLockName(projectA))).toBe(false);
    expect(url.searchParams.get('project')).toBe(id);
  });

  it('follows a project loaded into the store another way (e.g. Import): lock and URL move with it', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();

    const record = await repositoryFor(db).load(projectB);
    useProjectStore.getState().setProject(record!);
    await flush();

    expect(url.searchParams.get('project')).toBe(projectB);
    expect(locks.isHeld(projectLockName(projectB))).toBe(true);
    expect(locks.isHeld(projectLockName(projectA))).toBe(false);
    expect(tabs.getStatus()).toEqual({ kind: 'editing', projectId: projectB });
  });

  it('isOpenElsewhere reports projects locked by other tabs only', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();
    locks.holdFromOtherTab(projectLockName(projectB));
    await flush();

    expect(await tabs.isOpenElsewhere(projectB)).toBe(true);
    expect(await tabs.isOpenElsewhere(projectA)).toBe(false);
  });

  it('asks the owning tab to come to the front, and focuses itself when asked', async () => {
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    await tabs.openInitialProject();

    tabs.requestFocus(projectB);
    expect(hub.sent).toContainEqual({ type: 'focus-project', projectId: projectB });

    hub.deliverFromOtherTab({ type: 'focus-project', projectId: projectB });
    expect(focusCalls).toBe(0);
    hub.deliverFromOtherTab({ type: 'focus-project', projectId: projectA });
    expect(focusCalls).toBe(1);
  });

  it('does not auto-save while blocked, and starts once the project is opened', async () => {
    const releaseOther = locks.holdFromOtherTab(projectLockName(projectA));
    await flush();
    url.searchParams.set('project', projectA);
    const tabs = makeTabs();
    const opening = tabs.openInitialProject();
    await flush();

    // While blocked, a stray change in this tab must not be written anywhere.
    const strayPage = useProjectStore.getState().addPage('stray while blocked');
    await new Promise((resolve) => setTimeout(resolve, 650));
    const repo = repositoryFor(db);
    const all = await Promise.all((await repo.list()).map((summary) => repo.load(summary.id)));
    expect(all.some((p) => Boolean(p?.pages[strayPage]))).toBe(false);

    releaseOther();
    await opening;
    expect(tabs.getStatus().kind).toBe('editing');
  });
});

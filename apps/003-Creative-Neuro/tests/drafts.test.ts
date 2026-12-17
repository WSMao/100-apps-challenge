/**
 * #139 — Draft area: drafts expire 7 days after their last edit, show a countdown, can be opened,
 * saved as a file or deleted; expired drafts (and their assets) are removed at start-up unless
 * they are open in some tab.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  db,
  getAsset,
  repositoryFor,
  saveAsset,
  saveProjectToDb,
  type ProjectRecord, openProjectId } from '../src/db/index.ts';
import { createProjectTabs, projectLockName, type ProjectTabs } from '../src/workspace/projectTabs.ts';
import { createProjectFiles, type ProjectFiles } from '../src/workspace/projectFiles.ts';
import {
  listDrafts,
  purgeExpiredDrafts,
  startDraftExpiry,
  trackOpenProject,
  DRAFT_RETENTION_DAYS,
} from '../src/workspace/drafts.ts';
import { importProjectFromJson } from '../src/utils/exportUtils.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import { FakeChannelHub, FakeFileHandle, FakeLockManager } from './helpers/browserFakes.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);

const record = (id: string, name: string, updatedAt: number, location: ProjectRecord['location']): ProjectRecord => {
  const seed = createSeedProject();
  const pages = Object.fromEntries(
    Object.entries(seed.pages).map(([pid, page]) => [pid, { ...page, projectId: id }])
  );
  return {
    ...seed.project,
    id,
    name,
    pages,
    boards: seed.boards,
    nodes: seed.nodes,
    edges: seed.edges,
    updatedAt,
    location,
  };
};

const draft = (id: string, ageDays: number) =>
  record(id, `Draft ${id}`, NOW - ageDays * DAY, { kind: 'draft' });

describe('#139 draft listing and expiry', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.assets.clear();
    await db.settings.clear();
    // The draft area has been running for a while in these tests.
    await startDraftExpiry(db, NOW - 30 * DAY);
  });

  it('drafts that existed before the draft area first ran get a full 7 days from that moment', async () => {
    await db.settings.clear(); // first run of this version
    const repo = repositoryFor(db);
    await repo.save(draft('untouched-for-months', 90));

    expect(await purgeExpiredDrafts(db, { now: NOW, isOpen: async () => false })).toEqual([]);
    const [entry] = await listDrafts(db, { now: NOW });
    expect(entry.daysLeft).toBe(DRAFT_RETENTION_DAYS);

    const eightDaysLater = NOW + 8 * DAY;
    expect(await purgeExpiredDrafts(db, { now: eightDaysLater, isOpen: async () => false })).toEqual([
      'untouched-for-months',
    ]);
  });

  it('lists only drafts, soonest to expire first, with whole days left', async () => {
    const repo = repositoryFor(db);
    await repo.save(draft('fresh', 0));
    await repo.save(draft('older', 2.5));
    await repo.save(draft('last-day', 6.9));
    await repo.save(record('saved', 'Saved', NOW - 3 * DAY, { kind: 'file', fileName: 'saved.neuro.json' }));

    const drafts = await listDrafts(db, { now: NOW });
    expect(drafts.map((d) => d.id)).toEqual(['last-day', 'older', 'fresh']);
    expect(drafts.map((d) => d.daysLeft)).toEqual([1, 5, DRAFT_RETENTION_DAYS]);
    expect(drafts[0].expiresAt).toBe(NOW - 6.9 * DAY + DRAFT_RETENTION_DAYS * DAY);
  });

  it('purges expired drafts and their assets, keeping open drafts, fresh drafts and files', async () => {
    const repo = repositoryFor(db);
    await repo.save(draft('expired', 8));
    await repo.save(draft('expired-but-open', 9));
    await repo.save(draft('fresh', 1));
    await repo.save(record('old-file', 'Old file', NOW - 30 * DAY, { kind: 'file', fileName: 'old.neuro.json' }));
    await saveAsset({ id: 'asset-expired', projectId: 'expired', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: 0 });
    await saveAsset({ id: 'asset-fresh', projectId: 'fresh', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==', createdAt: 0 });

    const removed = await purgeExpiredDrafts(db, {
      now: NOW,
      isOpen: async (id) => id === 'expired-but-open',
    });

    expect(removed).toEqual(['expired']);
    expect((await repo.list()).map((s) => s.id).sort()).toEqual(['expired-but-open', 'fresh', 'old-file']);
    expect(await getAsset('asset-expired', openProjectId())).toBeUndefined();
    expect(await getAsset('asset-fresh', openProjectId())).toBeDefined();
  });
});

describe('#139 countdown follows edits, not opens', () => {
  let tabs: ProjectTabs;

  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    let url = new URL('file:///app/index.html');
    tabs = createProjectTabs(useProjectStore, db, {
      locks: new FakeLockManager(),
      channel: new FakeChannelHub().channel(),
      getUrl: () => new URL(url),
      replaceUrl: (next) => {
        url = new URL(next);
      },
      hasFocus: () => true,
      onFocusChange: () => {},
      notify: () => {},
    });
    await tabs.openInitialProject();
  });

  afterEach(() => tabs.dispose());

  it('opening a draft does not restart its countdown; editing it does', async () => {
    const threeDaysAgo = Date.now() - 3 * DAY;
    await repositoryFor(db).save(record('to-open', 'To open', threeDaysAgo, { kind: 'draft' }));

    await tabs.openProject('to-open');
    await new Promise((resolve) => setTimeout(resolve, 650));
    expect((await repositoryFor(db).load('to-open'))?.updatedAt).toBe(threeDaysAgo);

    useProjectStore.getState().addPage('an edit');
    await new Promise((resolve) => setTimeout(resolve, 650));
    const [entry] = (await listDrafts(db)).filter((d) => d.id === 'to-open');
    expect(entry.daysLeft).toBe(DRAFT_RETENTION_DAYS);
  });
});

describe('#139 saving a draft from the draft area', () => {
  let locks: FakeLockManager;
  let hub: FakeChannelHub;
  let tabs: ProjectTabs;
  let files: ProjectFiles;
  let saveHandles: FakeFileHandle[];
  let messages: string[];

  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    locks = new FakeLockManager();
    hub = new FakeChannelHub();
    saveHandles = [];
    messages = [];
    let url = new URL('file:///app/index.html');
    tabs = createProjectTabs(useProjectStore, db, {
      locks,
      channel: hub.channel(),
      getUrl: () => new URL(url),
      replaceUrl: (next) => {
        url = new URL(next);
      },
      hasFocus: () => true,
      onFocusChange: () => {},
      notify: () => {},
    });
    await tabs.openInitialProject();
    files = createProjectFiles(useProjectStore, db, tabs, {
      showSaveFilePicker: async () => {
        const handle = saveHandles.shift();
        if (!handle) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        return handle;
      },
      pickFileWithInput: async () => null,
      download: () => {},
      notify: (m) => messages.push(m),
    });
  });

  afterEach(() => {
    files.dispose();
    tabs.dispose();
  });

  it('saves a draft that is not open as a file and removes it from the draft area', async () => {
    await repositoryFor(db).save(record('closed-draft', 'Closed draft', Date.now(), { kind: 'draft' }));
    const handle = new FakeFileHandle('closed.neuro.json');
    saveHandles.push(handle);

    expect(await files.saveAs('closed-draft')).toBe('saved');
    expect(importProjectFromJson(handle.content).id).toBe('closed-draft');
    expect((await repositoryFor(db).load('closed-draft'))?.location).toMatchObject({ kind: 'file', fileName: 'closed.neuro.json' });
    expect((await repositoryFor(db).load('closed-draft'))?.name).toBe('closed'); // #173
    expect(importProjectFromJson(handle.content).project.name).toBe('closed');
    expect((await listDrafts(db)).some((d) => d.id === 'closed-draft')).toBe(false);
    expect(useProjectStore.getState().project.id).not.toBe('closed-draft');
  });

  it('saving the draft open in this tab behaves like ⌘S', async () => {
    const current = useProjectStore.getState().project.id;
    const handle = new FakeFileHandle('current.neuro.json');
    saveHandles.push(handle);

    expect(await files.saveAs(current)).toBe('saved');
    expect(useProjectStore.getState().projectLocation).toMatchObject({ kind: 'file', fileName: 'current.neuro.json' });
  });

  it('saves a draft another tab has open, and tells that tab (it reloads on focus)', async () => {
    await repositoryFor(db).save(record('elsewhere', 'Elsewhere', Date.now(), { kind: 'draft' }));
    locks.holdFromOtherTab(projectLockName('elsewhere'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const handle = new FakeFileHandle('elsewhere.neuro.json');
    saveHandles.push(handle);

    expect(await files.saveAs('elsewhere')).toBe('saved');
    expect((await repositoryFor(db).load('elsewhere'))?.location).toMatchObject({ kind: 'file' });
    expect(hub.sent).toContainEqual({ type: 'project-saved', projectId: 'elsewhere' });
  });
});

describe('#139 (PR feedback) countdown starts when a draft is closed', () => {
  const MINUTE = 60 * 1000;

  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    await startDraftExpiry(db, NOW - 60 * DAY);
    useProjectStore.getState().resetToSeed();
  });

  afterEach(() => vi.useRealTimers());

  it('lists drafts open in some tab as open (no countdown) and never purges them', async () => {
    await repositoryFor(db).save(draft('open-now', 30));
    await repositoryFor(db).save(draft('closed', 2));
    const isOpen = async (id: string) => id === 'open-now';

    const drafts = await listDrafts(db, { now: NOW, isOpen });
    expect(drafts.map((d) => [d.id, d.open])).toEqual([
      ['open-now', true],
      ['closed', false],
    ]);
    expect(await purgeExpiredDrafts(db, { now: NOW, isOpen })).toEqual([]);
  });

  it('a draft that stayed open without edits counts down from when it was closed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW - 20 * DAY);
    const draftId = useProjectStore.getState().createProject('Read for weeks, never saved');
    await repositoryFor(db).save({ ...(await importRecordFromStore()), updatedAt: NOW - 20 * DAY });

    const tracker = trackOpenProject(useProjectStore, db, { intervalMs: 10 * MINUTE });
    await vi.advanceTimersByTimeAsync(19 * DAY); // open the whole time, no edits
    tracker.dispose(); // e.g. the browser crashed: the last record is at most 10 minutes old

    const [entry] = await listDrafts(db, { now: NOW });
    expect(entry.id).toBe(draftId);
    expect(entry.daysLeft).toBe(DRAFT_RETENTION_DAYS - 1);
    expect(await purgeExpiredDrafts(db, { now: NOW, isOpen: async () => false })).toEqual([]);
  });

  it('records the moment a draft is left (switching project or closing the page)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW - 3 * DAY);
    const first = useProjectStore.getState().createProject('First');
    await repositoryFor(db).save({ ...(await importRecordFromStore()), updatedAt: NOW - 30 * DAY });
    const tracker = trackOpenProject(useProjectStore, db, { intervalMs: 10 * MINUTE });

    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    useProjectStore.getState().createProject('Second'); // leaves "First" at NOW - 3 days + 3 min
    await vi.advanceTimersByTimeAsync(0);
    await tracker.recordNow(); // page hide on "Second"
    tracker.dispose();

    const entry = (await listDrafts(db, { now: NOW })).find((d) => d.id === first)!;
    expect(entry.expiresAt).toBe(NOW - 3 * DAY + 3 * MINUTE + DRAFT_RETENTION_DAYS * DAY);
  });
});

/** The store's current project as a stored record. */
async function importRecordFromStore(): Promise<ProjectRecord> {
  const s = useProjectStore.getState();
  return { ...s.project, boards: s.boards, pages: s.pages, nodes: s.nodes, edges: s.edges, location: { kind: 'draft' } };
}

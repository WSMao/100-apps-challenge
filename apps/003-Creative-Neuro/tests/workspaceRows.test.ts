/**
 * #174 — The Workspace window shows every project (Home, 最近開啟, 草稿) as the same kind of row:
 * name, description, modified and opened dates, where it is saved, a blue dot for the project open
 * in this tab, and the draft countdown. ↑/↓ move the selection across all rows.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { db, repositoryFor, type ProjectRecord } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  draftRow,
  homeRows,
  moveSelection,
  openedAtOf,
  recentRow,
  savedPathOf,
} from '../src/workspace/workspaceRows.ts';
import { FakeDirectoryHandle, FakeFileHandle } from './helpers/browserFakes.ts';

const record = (id: string, extra: Partial<ProjectRecord> = {}): ProjectRecord => {
  useProjectStore.getState().resetToSeed();
  const s = useProjectStore.getState();
  return {
    ...s.project,
    id,
    name: id,
    pages: s.pages,
    boards: s.boards,
    nodes: {},
    edges: {},
    location: { kind: 'draft' },
    ...extra,
  } as ProjectRecord;
};

describe('#174 moving the selection with ↑/↓', () => {
  const keys = ['home:a', 'recent:b', 'drafts:c'];

  it('starts at the first row (↓) or the last row (↑) when nothing is selected', () => {
    expect(moveSelection(keys, null, 1)).toBe('home:a');
    expect(moveSelection(keys, null, -1)).toBe('drafts:c');
  });

  it('moves across zones and stops at both ends', () => {
    expect(moveSelection(keys, 'home:a', 1)).toBe('recent:b');
    expect(moveSelection(keys, 'recent:b', 1)).toBe('drafts:c');
    expect(moveSelection(keys, 'drafts:c', 1)).toBe('drafts:c');
    expect(moveSelection(keys, 'home:a', -1)).toBe('home:a');
  });

  it('nothing to select in an empty window', () => {
    expect(moveSelection([], null, 1)).toBeNull();
  });
});

describe('#174 row contents', () => {
  it('a draft shows its countdown only when no tab has it open', () => {
    const base = { id: 'd', name: 'Draft', description: 'notes', updatedAt: 5, pageCount: 1, expiresAt: 0, openedAt: 3 };
    expect(draftRow({ ...base, open: false, daysLeft: 4 }, 'other', 3)).toMatchObject({
      key: 'drafts:d',
      projectId: 'd',
      name: 'Draft',
      description: 'notes',
      modifiedAt: 5,
      openedAt: 3,
      daysLeft: 4,
      isOpenHere: false,
    });
    expect(draftRow({ ...base, open: true, daysLeft: 4 }, 'd', 3)).toMatchObject({ daysLeft: undefined, isOpenHere: true });
  });

  it('a recent project carries its open time and file name', () => {
    const row = recentRow(
      { id: 'r', name: 'Recent', updatedAt: 9, pageCount: 1, locationKind: 'file', fileName: 'Recent.neuro.json', openedAt: 7 },
      'other'
    );
    expect(row).toMatchObject({ key: 'recent:r', location: 'file', fileName: 'Recent.neuro.json', openedAt: 7, description: '' });
  });
});

describe('#174 the opened date', () => {
  beforeEach(async () => {
    await db.settings.clear();
  });

  it('is when Recent recorded the open, else the last time a tab had it open', async () => {
    await db.settings.put({ key: 'recentProjects', value: [{ projectId: 'recent', openedAt: 100 }] });
    await db.settings.put({ key: 'draftLastOpen:recent', value: 900 });
    await db.settings.put({ key: 'draftLastOpen:older', value: 50 });
    expect(await openedAtOf(db, 'recent')).toBe(100);
    expect(await openedAtOf(db, 'older')).toBe(50);
    expect(await openedAtOf(db, 'never')).toBeNull();
  });
});

describe('#174 Home rows', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
    await db.settings.clear();
  });

  it('a Home file opened before shows that project (description, open time, blue dot)', async () => {
    const home = new FakeDirectoryHandle('Projects');
    const known = home.add(new FakeFileHandle('Known.neuro.json', '{}', 20)) as FakeFileHandle;
    const fresh = home.add(new FakeFileHandle('Fresh.neuro.json', '{}', 30)) as FakeFileHandle;
    // Same file name elsewhere on disk: not the same project.
    const lookalike = new FakeFileHandle('Fresh.neuro.json');
    await repositoryFor(db).save(record('known', { description: 'about it', location: { kind: 'file', fileName: known.name, handle: known } }));
    await repositoryFor(db).save(record('other', { location: { kind: 'file', fileName: lookalike.name, handle: lookalike } }));
    await db.settings.put({ key: 'draftLastOpen:known', value: 11 });

    const rows = await homeRows(
      db,
      'Projects',
      [
        { name: known.name, lastModified: 20, handle: known },
        { name: fresh.name, lastModified: 30, handle: fresh },
      ],
      'known'
    );

    expect(rows[0]).toMatchObject({
      key: 'home:Known.neuro.json',
      projectId: 'known',
      name: 'Known',
      description: 'about it',
      modifiedAt: 20,
      openedAt: 11,
      path: 'Projects/Known.neuro.json',
      isOpenHere: true,
    });
    expect(rows[1]).toMatchObject({ projectId: null, name: 'Fresh', description: '', openedAt: null, isOpenHere: false });
  });
});

describe('#174 where a project is saved', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
  });

  it('a draft lives in this browser', async () => {
    await repositoryFor(db).save(record('d'));
    expect(await savedPathOf(db, 'd', undefined)).toBe('Draft in this browser (not saved as a file yet)');
  });

  it('a file inside Home shows its path from the Home folder', async () => {
    const home = new FakeDirectoryHandle('Projects');
    const sub = home.add(new FakeDirectoryHandle('2026')) as FakeDirectoryHandle;
    const file = sub.add(new FakeFileHandle('Deep.neuro.json')) as FakeFileHandle;
    await repositoryFor(db).save(record('deep', { location: { kind: 'file', fileName: file.name, handle: file } }));
    expect(await savedPathOf(db, 'deep', home)).toBe('Projects/2026/Deep.neuro.json');
  });

  it('a file outside Home shows its file name (browsers do not reveal full paths)', async () => {
    const file = new FakeFileHandle('Elsewhere.neuro.json');
    await repositoryFor(db).save(record('elsewhere', { location: { kind: 'file', fileName: file.name, handle: file } }));
    expect(await savedPathOf(db, 'elsewhere', new FakeDirectoryHandle('Projects'))).toBe('Elsewhere.neuro.json');
  });
});

describe('#174 summaries carry the description', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.summaries.clear();
  });

  it('is listed without reading the project, and older summaries get it once', async () => {
    await repositoryFor(db).save(record('p', { description: 'what it is' }));
    expect((await repositoryFor(db).list())[0].description).toBe('what it is');

    // A summary written before #174 has no description: it is rebuilt once.
    await db.summaries.put({ id: 'p', name: 'p', updatedAt: 1, pageCount: 1, locationKind: 'draft' });
    expect((await repositoryFor(db).list())[0].description).toBe('what it is');
  });
});

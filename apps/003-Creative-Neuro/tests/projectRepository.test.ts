/**
 * #134 — Project storage behind a repository interface, and a per-project storage location.
 * Public seams: `createIndexedDbProjectRepository`, db module load/save, store actions.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  CreativeNeuroDB,
  createIndexedDbProjectRepository,
  saveProjectToDb,
  setupAutoSave,
  db,
  type ProjectRecord,
} from '../src/db/index.ts';
import { openTab, closeTab } from './helpers/workspaceTab.ts';

afterEach(() => closeTab());
import { buildUnifiedProjectPayload } from '../src/utils/exportUtils.ts';
import { createSeedProject } from '../src/store/seedData.ts';

const seedRecord = (id: string, name: string): ProjectRecord => {
  const seed = createSeedProject();
  return {
    ...seed.project,
    id,
    name,
    boards: seed.boards,
    pages: seed.pages,
    nodes: seed.nodes,
    edges: seed.edges,
    location: { kind: 'draft' },
  };
};

const temporal = () =>
  (useProjectStore as unknown as { temporal: { getState: () => { undo: () => void; clear: () => void } } })
    .temporal.getState();

describe('#134 IndexedDB project repository', () => {
  let database: CreativeNeuroDB;

  beforeEach(() => {
    database = new CreativeNeuroDB();
  });

  it('saves, loads, lists and deletes projects', async () => {
    const repo = createIndexedDbProjectRepository(database);
    await repo.save(seedRecord('p1', 'Alpha'));
    await repo.save(seedRecord('p2', 'Beta'));

    expect((await repo.load('p1'))?.name).toBe('Alpha');
    const summaries = await repo.list();
    expect(summaries.map((s) => s.name).sort()).toEqual(['Alpha', 'Beta']);
    expect(summaries[0]).toMatchObject({ pageCount: expect.any(Number), updatedAt: expect.any(Number) });

    await repo.delete('p1');
    expect(await repo.load('p1')).toBeNull();
    expect((await repo.list()).map((s) => s.id)).toEqual(['p2']);
  });

  it('returns null for a missing or corrupted record', async () => {
    const repo = createIndexedDbProjectRepository(database);
    expect(await repo.load('nope')).toBeNull();
    await database.projects.put({ id: 'bad', pages: 'oops' } as unknown as ProjectRecord);
    expect(await repo.load('bad')).toBeNull();
  });

  it('loads a legacy record without a location as a draft', async () => {
    const repo = createIndexedDbProjectRepository(database);
    const legacy = seedRecord('legacy', 'Old') as Partial<ProjectRecord>;
    delete legacy.location;
    await database.projects.put(legacy as ProjectRecord);

    expect((await repo.load('legacy'))?.location).toEqual({ kind: 'draft' });
  });
});

describe('#134 project location in the store', () => {
  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
  });

  it('new and seed projects are drafts', () => {
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });
    useProjectStore.getState().setProjectLocation({ kind: 'file', fileName: 'a.neuro.json' });
    useProjectStore.getState().createProject('Fresh');
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });
  });

  it('persists a file location across save and reload', async () => {
    const database = new CreativeNeuroDB();
    useProjectStore.getState().setProjectLocation({ kind: 'file', fileName: 'plan.neuro.json' });
    await saveProjectToDb(useProjectStore.getState(), database);

    useProjectStore.getState().resetToSeed();
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });

    await openTab(database);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'file', fileName: 'plan.neuro.json' });
  });

  it('auto-saves a location change on its own (no other edit needed)', async () => {
    vi.useFakeTimers();
    const database = new CreativeNeuroDB();
    const stop = setupAutoSave(useProjectStore, database, 500);
    try {
      useProjectStore.getState().setProjectLocation({ kind: 'file', fileName: 'only-location.neuro.json' });
      await vi.advanceTimersByTimeAsync(500);
      const saved = await database.projects.get(useProjectStore.getState().project.id);
      expect(saved?.location).toEqual({ kind: 'file', fileName: 'only-location.neuro.json' });
    } finally {
      stop();
      vi.useRealTimers();
    }
  });

  it('switchProject restores the target project location', async () => {
    const draftId = useProjectStore.getState().project.id;
    await saveProjectToDb(useProjectStore.getState(), db);
    const fileId = useProjectStore.getState().createProject('Saved');
    useProjectStore.getState().setProjectLocation({ kind: 'file', fileName: 'saved.neuro.json' });
    await saveProjectToDb(useProjectStore.getState(), db);

    await useProjectStore.getState().switchProject(draftId);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'draft' });
    await useProjectStore.getState().switchProject(fileId);
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'file', fileName: 'saved.neuro.json' });
  });

  it('undo does not revert the location', () => {
    temporal().clear();
    useProjectStore.getState().addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      data: { label: 'x', layoutMode: 'manual' },
    });
    useProjectStore.getState().setProjectLocation({ kind: 'file', fileName: 'kept.neuro.json' });
    useProjectStore.getState().undo();
    expect(useProjectStore.getState().projectLocation).toEqual({ kind: 'file', fileName: 'kept.neuro.json' });
  });

  it('exported .neuro.json does not carry the location', () => {
    useProjectStore.getState().setProjectLocation({ kind: 'file', fileName: 'secret.neuro.json' });
    const json = JSON.stringify(buildUnifiedProjectPayload(useProjectStore.getState()));
    expect(json).not.toContain('secret.neuro.json');
  });

  it('movePageToProject refuses a corrupted target project instead of writing into it', async () => {
    const database = new CreativeNeuroDB();
    await database.projects.put({ id: 'broken', pages: 'oops' } as unknown as ProjectRecord);
    const pageId = useProjectStore.getState().addPage('to move');

    const moved = await useProjectStore.getState().movePageToProject(pageId, 'broken', database);
    expect(moved).toBe(false);
    expect(useProjectStore.getState().pages[pageId]).toBeDefined();
  });

  it('refreshAvailableProjects and deleteProject go through storage', async () => {
    const firstId = useProjectStore.getState().project.id;
    await saveProjectToDb(useProjectStore.getState(), db);
    const otherId = useProjectStore.getState().createProject('Other');
    await saveProjectToDb(useProjectStore.getState(), db);

    await useProjectStore.getState().refreshAvailableProjects();
    expect(useProjectStore.getState().availableProjects.map((p) => p.id)).toContain(otherId);

    await useProjectStore.getState().switchProject(firstId); // the open project can't be deleted (#124)
    await useProjectStore.getState().deleteProject(otherId);
    expect(await db.projects.get(otherId)).toBeUndefined();
  });
});

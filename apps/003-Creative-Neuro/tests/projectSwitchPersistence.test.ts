/**
 * #123 — Edits made just before switching or creating a project must reach IndexedDB.
 * Public seams: store actions (`createProject`, `switchProject`, `addNode`) + the `db` module.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { db, setupAutoSave, saveProjectToDb } from '../src/db/index.ts';

const LONG_DEBOUNCE_MS = 10_000; // longer than any test, so only an explicit flush can save

describe('#123 pending edits survive project switch / create', () => {
  let stopAutoSave: () => void = () => {};

  beforeEach(async () => {
    await db.projects.clear();
    await db.settings.clear();
    useProjectStore.getState().resetToSeed();
    await saveProjectToDb(useProjectStore.getState(), db);
    stopAutoSave = setupAutoSave(useProjectStore, db, LONG_DEBOUNCE_MS);
  });

  afterEach(() => {
    stopAutoSave();
  });

  const addMarkerNode = (label: string): string =>
    useProjectStore.getState().addNode({
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label, layoutMode: 'manual' },
    });

  it('saves the previous project when switching away before the debounce fires', async () => {
    const projectA = useProjectStore.getState().project.id;
    const projectB = useProjectStore.getState().createProject('Project B');
    await saveProjectToDb(useProjectStore.getState(), db);
    await useProjectStore.getState().switchProject(projectA);

    const markerId = addMarkerNode('edited right before switching');
    await useProjectStore.getState().switchProject(projectB);
    expect(useProjectStore.getState().project.id).toBe(projectB);

    const savedA = await db.projects.get(projectA);
    expect(savedA?.nodes[markerId]?.data.label).toBe('edited right before switching');
  });

  it('saves the previous project when creating a new project before the debounce fires', async () => {
    const projectA = useProjectStore.getState().project.id;

    const markerId = addMarkerNode('edited right before creating');
    useProjectStore.getState().createProject('Project C');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const savedA = await db.projects.get(projectA);
    expect(savedA?.nodes[markerId]?.data.label).toBe('edited right before creating');
  });
});

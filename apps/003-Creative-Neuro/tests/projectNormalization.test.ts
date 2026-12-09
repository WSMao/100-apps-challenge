/**
 * #130 — One normalization for project data, whether it is loaded from storage
 * (validateAndSanitizeProjectRecord) or put into the store directly (setProject, e.g. Import).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { validateAndSanitizeProjectRecord, type ProjectRecord } from '../src/db/index.ts';
import { createSeedProject } from '../src/store/seedData.ts';

const legacyRecord = (): ProjectRecord => {
  const seed = createSeedProject();
  const pageId = seed.project.pageIds[0];
  const legacyText = {
    id: 'legacy-text',
    type: 'text',
    position: { x: 0, y: 0 },
    // Saved by an old version: lock lived in `layoutMode`, and text had a white background.
    data: { label: 'old note', layoutMode: 'fixed', backgroundColor: '#ffffff' },
  } as unknown as ProjectRecord['nodes'][string];
  return {
    ...seed.project,
    id: 'proj-legacy',
    name: 'Creative-Neuro Showcase',
    boards: seed.boards,
    pages: { ...seed.pages, [pageId]: { ...seed.pages[pageId], nodeIds: [...seed.pages[pageId].nodeIds, 'legacy-text'] } },
    nodes: { ...seed.nodes, 'legacy-text': legacyText },
    edges: seed.edges,
  };
};

describe('#130 one project normalization', () => {
  beforeEach(() => useProjectStore.getState().resetToSeed());

  it('loading from storage and setProject normalize legacy data the same way', () => {
    const loaded = validateAndSanitizeProjectRecord(structuredClone(legacyRecord()))!;
    useProjectStore.getState().setProject(structuredClone(legacyRecord()));
    const inStore = useProjectStore.getState();

    expect(inStore.project.name).toBe(loaded.name);
    expect(inStore.project.name).toBe('Demo');
    expect(inStore.nodes['legacy-text']).toEqual(loaded.nodes['legacy-text']);
    expect(inStore.nodes['legacy-text'].locked).toBe(true);
    expect(inStore.nodes['legacy-text'].data.backgroundColor).toBe('transparent');
  });

  it('does not modify the input record', () => {
    const input = legacyRecord();
    const snapshot = structuredClone(input);
    validateAndSanitizeProjectRecord(input);
    useProjectStore.getState().setProject(input);
    expect(input).toEqual(snapshot);
  });

  it('still rejects records that cannot be repaired', () => {
    expect(validateAndSanitizeProjectRecord({ id: 'x', pages: 'oops' })).toBeNull();
    expect(validateAndSanitizeProjectRecord({ id: 'x', pages: {} })).toBeNull();
    expect(validateAndSanitizeProjectRecord({ pages: {} })).toBeNull();
  });
});

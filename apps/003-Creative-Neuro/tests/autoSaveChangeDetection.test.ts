/**
 * #126 — Auto-save must not depend on every action remembering to bump `project.updatedAt`.
 * Public seams: the store and `setupAutoSave` against an in-memory CreativeNeuroDB.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, setupAutoSave } from '../src/db/index.ts';

const DEBOUNCE_MS = 500;

describe('#126 auto-save change detection', () => {
  let database: CreativeNeuroDB;
  let stop: () => void;
  let puts: number;

  beforeEach(() => {
    vi.useFakeTimers();
    useProjectStore.getState().resetToSeed();
    database = new CreativeNeuroDB();
    puts = 0;
    const put = database.projects.put.bind(database.projects);
    database.projects.put = ((item: Parameters<typeof put>[0]) => {
      puts += 1;
      return put(item);
    }) as typeof database.projects.put;
    stop = setupAutoSave(useProjectStore, database, DEBOUNCE_MS);
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  /** An edit made by an action that forgets to bump `project.updatedAt`. */
  const editWithoutTouchingUpdatedAt = (label: string) => {
    const state = useProjectStore.getState();
    const [nodeId] = Object.keys(state.nodes);
    useProjectStore.setState({
      nodes: { ...state.nodes, [nodeId]: { ...state.nodes[nodeId], data: { ...state.nodes[nodeId].data, label } } },
    });
    return nodeId;
  };

  it('saves an edit even when the action did not bump project.updatedAt', async () => {
    const nodeId = editWithoutTouchingUpdatedAt('first');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    editWithoutTouchingUpdatedAt('second'); // same signature-relevant fields as the first edit
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);

    const saved = await database.projects.get(useProjectStore.getState().project.id);
    expect(saved?.nodes[nodeId].data.label).toBe('second');
  });

  it('does not save for UI-only changes (selection, hover)', async () => {
    useProjectStore.getState().setSelectedNodes(Object.keys(useProjectStore.getState().nodes).slice(0, 1));
    useProjectStore.setState({ hoveredNodeId: 'whatever' });
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS * 2);
    expect(puts).toBe(0);
  });

  it('writes once for a burst of edits', async () => {
    editWithoutTouchingUpdatedAt('a');
    editWithoutTouchingUpdatedAt('b');
    editWithoutTouchingUpdatedAt('c');
    await vi.advanceTimersByTimeAsync(DEBOUNCE_MS);
    expect(puts).toBe(1);
  });
});

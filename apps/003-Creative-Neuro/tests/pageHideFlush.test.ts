/**
 * #125 — Pending auto-save must be written as soon as the page is hidden or unloaded,
 * and nothing is written when there is no pending change.
 * Public seams: `registerPageLifecycleFlush` + store actions + a CreativeNeuroDB instance
 * (the IndexedDB boundary is observed by counting `projects.put` calls).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import {
  CreativeNeuroDB,
  setupAutoSave,
  registerPageLifecycleFlush,
} from '../src/db/index.ts';

const LONG_DEBOUNCE_MS = 10_000;

class FakeDocument extends EventTarget {
  visibilityState: 'visible' | 'hidden' = 'visible';
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('#125 flush pending auto-save on page hide', () => {
  let database: CreativeNeuroDB;
  let putCount: number;
  let win: EventTarget;
  let doc: FakeDocument;
  let cleanups: Array<() => void>;

  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    database = new CreativeNeuroDB();
    putCount = 0;
    const originalPut = database.projects.put.bind(database.projects);
    database.projects.put = ((item: Parameters<typeof originalPut>[0]) => {
      putCount += 1;
      return originalPut(item);
    }) as typeof database.projects.put;
    win = new EventTarget();
    doc = new FakeDocument();
    cleanups = [
      setupAutoSave(useProjectStore, database, LONG_DEBOUNCE_MS),
      registerPageLifecycleFlush(win, doc),
    ];
  });

  afterEach(() => {
    cleanups.forEach((fn) => fn());
  });

  const editProject = (): string =>
    useProjectStore.getState().addNode({
      type: 'shape',
      position: { x: 0, y: 0 },
      data: { label: 'pending edit', layoutMode: 'manual' },
    });

  it('writes the pending change when the tab becomes hidden', async () => {
    const nodeId = editProject();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await tick();

    const projectId = useProjectStore.getState().project.id;
    const saved = await database.projects.get(projectId);
    expect(saved?.nodes[nodeId]?.data.label).toBe('pending edit');
  });

  it('writes the pending change on pagehide', async () => {
    const nodeId = editProject();
    win.dispatchEvent(new Event('pagehide'));
    await tick();

    const saved = await database.projects.get(useProjectStore.getState().project.id);
    expect(saved?.nodes[nodeId]).toBeDefined();
  });

  it('does not write when the tab becomes visible again', async () => {
    editProject();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await tick();
    expect(putCount).toBe(0);
  });

  it('does not write when nothing is pending', async () => {
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(new Event('beforeunload'));
    await tick();
    expect(putCount).toBe(0);
  });

  it('keeps a change pending when the write fails, so the next flush retries it', async () => {
    const originalPut = database.projects.put;
    let failNext = true;
    database.projects.put = ((item: Parameters<typeof originalPut>[0]) => {
      if (failNext) {
        failNext = false;
        return Promise.reject(new Error('QuotaExceededError'));
      }
      return originalPut(item);
    }) as typeof database.projects.put;

    const nodeId = editProject();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    await tick();
    win.dispatchEvent(new Event('pagehide'));
    await tick();

    const saved = await database.projects.get(useProjectStore.getState().project.id);
    expect(saved?.nodes[nodeId]).toBeDefined();
  });

  it('writes a pending change only once across hide + pagehide + beforeunload', async () => {
    editProject();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(new Event('beforeunload'));
    await tick();
    expect(putCount).toBe(1);
  });
});

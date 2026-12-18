/**
 * #127 — Tell the user when the browser copy cannot be saved: a failed IndexedDB write (e.g. storage
 * full) and a browser that cannot keep IndexedDB at all (in-memory mode).
 * Public seams: saveProjectToDb + saveProblem, CreativeNeuroDB.persistent, storageNotices().
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, saveProjectToDb } from '../src/db/index.ts';
import { saveProblem } from '../src/db/storageHealth.ts';

const getSaveProblem = saveProblem.get;
import { storageNotices } from '../src/workspace/storageNotices.ts';

const quotaError = () => Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });

describe('#127 save problems', () => {
  let database: CreativeNeuroDB;
  let failNext: Error | null;

  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    saveProblem.set(null); // module state: each test starts without a problem (#177)
    database = new CreativeNeuroDB();
    failNext = null;
    const put = database.projects.put.bind(database.projects);
    database.projects.put = ((item: Parameters<typeof put>[0]) => {
      if (failNext) {
        const error = failNext;
        failNext = null;
        return Promise.reject(error);
      }
      return put(item);
    }) as typeof database.projects.put;
  });

  it('records why a save failed and clears it on the next successful save', async () => {
    failNext = quotaError();
    expect(await saveProjectToDb(useProjectStore.getState(), database)).toBe(false);
    expect(getSaveProblem()).toEqual({ reason: 'quota' });

    expect(await saveProjectToDb(useProjectStore.getState(), database)).toBe(true);
    expect(getSaveProblem()).toBeNull();
  });

  it('classifies other failures as unknown', async () => {
    failNext = new Error('disk on fire');
    await saveProjectToDb(useProjectStore.getState(), database);
    expect(getSaveProblem()).toEqual({ reason: 'unknown' });
  });

  it('a database without native IndexedDB reports it does not persist', () => {
    // Node has no IndexedDB, so this is the in-memory fallback a restricted browser gets.
    expect(new CreativeNeuroDB().persistent).toBe(false);
  });
});

describe('#127 storage notices', () => {
  it('shows nothing when storage works', () => {
    expect(storageNotices({ persistent: true, saveProblem: null, unavailableDismissed: false })).toEqual([]);
  });

  it('explains a full storage and offers saving as a file', () => {
    const [notice] = storageNotices({ persistent: true, saveProblem: { reason: 'quota' }, unavailableDismissed: false });
    expect(notice).toMatchObject({ id: 'save-failed', action: 'save-as-file', dismissible: false });
    expect(notice.text).toContain('storage is full');
    expect(notice.text).toContain('⌘S');
  });

  it('warns persistently when the browser cannot keep projects, until dismissed for this page', () => {
    const [notice] = storageNotices({ persistent: false, saveProblem: null, unavailableDismissed: false });
    expect(notice).toMatchObject({ id: 'unavailable', action: 'save-as-file', dismissible: true });
    expect(notice.text).toContain('This browser cannot keep projects');
    expect(storageNotices({ persistent: false, saveProblem: null, unavailableDismissed: true })).toEqual([]);
  });
});

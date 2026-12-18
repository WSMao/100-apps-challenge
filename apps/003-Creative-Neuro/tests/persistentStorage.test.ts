/**
 * #132 — Ask the browser to keep IndexedDB under storage pressure, once, after the first successful
 * save. `navigator.storage` is the browser boundary and is faked.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { requestPersistentStorage } from '../src/db/persistentStorage.ts';
import { CreativeNeuroDB, saveProjectToDb } from '../src/db/index.ts';
import { useProjectStore } from '../src/store/projectStore.ts';

const fakeStorage = (alreadyPersisted: boolean, grants: boolean) => {
  const calls = { persist: 0 };
  return {
    calls,
    storage: {
      persisted: async () => alreadyPersisted,
      persist: async () => {
        calls.persist += 1;
        return grants;
      },
    },
  };
};

describe('#132 persistent storage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for persistence and reports the answer', async () => {
    const granted = fakeStorage(false, true);
    expect(await requestPersistentStorage(granted.storage)).toBe('persisted');
    expect(granted.calls.persist).toBe(1);

    const denied = fakeStorage(false, false);
    expect(await requestPersistentStorage(denied.storage)).toBe('denied');
  });

  it('does not ask again when storage is already persistent', async () => {
    const already = fakeStorage(true, true);
    expect(await requestPersistentStorage(already.storage)).toBe('persisted');
    expect(already.calls.persist).toBe(0);
  });

  it('skips browsers without the Storage API without throwing', async () => {
    expect(await requestPersistentStorage(undefined)).toBe('unsupported');
    expect(await requestPersistentStorage({})).toBe('unsupported');
  });

  it('is requested once, after the first successful save', async () => {
    const { storage, calls } = fakeStorage(false, true);
    vi.stubGlobal('navigator', { storage });
    useProjectStore.getState().resetToSeed();
    const database = new CreativeNeuroDB();

    expect(calls.persist).toBe(0);
    await saveProjectToDb(useProjectStore.getState(), database);
    await saveProjectToDb(useProjectStore.getState(), database);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.persist).toBe(1);
  });
});

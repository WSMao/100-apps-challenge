/**
 * Review fix (#275): signing out on a shared computer. Unsynced edits would be lost, so the user is
 * warned and must confirm; after signing out the account's cloud cache is gone from this device, while
 * local drafts and files stay.
 */
import { describe, expect, it, vi } from 'vitest';
import { CreativeNeuroDB } from '../src/db/index.ts';
import { signOutOfThisDevice } from '../src/account/signOut.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { AuthService } from '../src/auth/types.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

const record = (id: string): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name: id, boards: seed.boards, pages: seed.pages, nodes: {}, edges: {}, location: { kind: 'cloud' } } as unknown as ProjectRecord;
};

function setup(unsynced: boolean) {
  const signOut = vi.fn(async () => {});
  const auth: AuthService = {
    getState: () => ({ status: 'signedIn', user: { id: 'user-a', email: 'a@x.test' } }),
    subscribe: () => () => {},
    signIn: async () => {},
    signOut,
    getAccessToken: async () => 'token-a',
  };
  const database = new CreativeNeuroDB();
  const confirmDiscard = vi.fn(() => false);
  const run = async () => {
    await database.projects.put({ ...record('local-1'), location: { kind: 'draft' } } as ProjectRecord);
    const entry = (id: string, ownerId: string) => ({ id, ownerId, record: record(id), baseVersion: 1, dirty: unsynced, seq: 0 });
    await database.cloudCache.put(entry('c1', 'user-a'));
    await database.cloudCache.put(entry('c3', 'user-b'));
  };
  return { auth, signOut, database, confirmDiscard, run, hasUnsynced: () => unsynced };
}

describe('sign out of this device', () => {
  it('with unsynced edits it asks first; declining signs nobody out and keeps everything', async () => {
    const s = setup(true);
    await s.run();
    const done = await signOutOfThisDevice({ auth: s.auth, database: s.database, hasUnsynced: s.hasUnsynced, confirmDiscard: s.confirmDiscard });
    expect(s.confirmDiscard).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);
    expect(s.signOut).not.toHaveBeenCalled();
    expect(await s.database.cloudCache.get('c1')).toBeDefined();
  });

  it('confirmed (or nothing unsynced): signs out, removes only this account cloud cache, keeps local projects and other accounts', async () => {
    const s = setup(true);
    await s.run();
    const forget = vi.fn();
    const done = await signOutOfThisDevice({ auth: s.auth, database: s.database, hasUnsynced: s.hasUnsynced, confirmDiscard: () => true, forgetSyncState: forget });
    expect(done).toBe(true);
    expect(forget).toHaveBeenCalledTimes(1);
    expect(s.signOut).toHaveBeenCalledTimes(1);
    expect(await s.database.cloudCache.get('c1')).toBeUndefined();
    expect(await s.database.cloudCache.get('c3')).toBeDefined();
    expect(await s.database.projects.get('local-1')).toBeDefined();

    const clean = setup(false);
    await clean.run();
    await signOutOfThisDevice({ auth: clean.auth, database: clean.database, hasUnsynced: clean.hasUnsynced, confirmDiscard: clean.confirmDiscard });
    expect(clean.confirmDiscard).not.toHaveBeenCalled(); // nothing to lose: no question
    expect(await clean.database.cloudCache.get('c1')).toBeUndefined();
  });
});

/**
 * #326 — Deleting my account from the app: asks the server function (Supabase) or, in the fake dev/E2E
 * setup, clears the fake cloud in the browser; then removes this account's cloud cache, signs out, and
 * leaves the local projects of this device alone.
 */
import { describe, expect, it, vi } from 'vitest';
import { CreativeNeuroDB } from '../src/db/index.ts';
import { deleteMyAccount, DeleteAccountError } from '../src/account/deleteAccount.ts';
import { clearFakeCloudOf } from '../src/cloud/fakeCloudAccount.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { createFakeCloudFiles } from '../src/cloud/fakeCloudFiles.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { AuthService } from '../src/auth/types.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

const record = (id: string): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name: id, boards: seed.boards, pages: seed.pages, nodes: {}, edges: {}, location: { kind: 'cloud' } } as unknown as ProjectRecord;
};

function fakeAuth(signedIn = true) {
  const signOut = vi.fn(async () => {});
  const auth: AuthService = {
    getState: () => (signedIn ? { status: 'signedIn', user: { id: 'user-a', email: 'a@x.test' } } : { status: 'signedOut' }),
    subscribe: () => () => {},
    signIn: async () => {},
    signOut,
    getAccessToken: async () => (signedIn ? 'token-a' : null),
  };
  return { auth, signOut };
}

async function databaseWithCache() {
  const database = new CreativeNeuroDB();
  await database.projects.put({ ...record('local-1'), location: { kind: 'draft' } } as ProjectRecord);
  const entry = (id: string, ownerId: string) => ({ id, ownerId, record: record(id), baseVersion: 1, dirty: false, seq: 0 });
  await database.cloudCache.put(entry('c1', 'user-a'));
  await database.cloudCache.put(entry('c2', 'user-a'));
  await database.cloudCache.put(entry('c3', 'user-b'));
  return database;
}

describe('delete my account (server)', () => {
  it('posts to the server function with the token, then removes this account cache, signs out and keeps local projects', async () => {
    const database = await databaseWithCache();
    const { auth, signOut } = fakeAuth();
    const doFetch = vi.fn(async () => Response.json({ deleted: true }));
    await deleteMyAccount({ auth, database, fetch: doFetch as unknown as typeof fetch, mode: 'server' });
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/account/delete');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer token-a');
    expect((await database.cloudCache.toArray()).map((e) => e.id)).toEqual(['c3']);
    expect((await database.projects.toArray()).map((p) => p.id)).toEqual(['local-1']);
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('keeps everything and does not sign out when the server fails, so the user can try again', async () => {
    const database = await databaseWithCache();
    const { auth, signOut } = fakeAuth();
    const doFetch = vi.fn(async () => Response.json({ error: { code: 'delete-failed', message: 'x' } }, { status: 500 }));
    await expect(deleteMyAccount({ auth, database, fetch: doFetch as unknown as typeof fetch, mode: 'server' })).rejects.toBeInstanceOf(DeleteAccountError);
    expect(await database.cloudCache.count()).toBe(3);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('refuses when nobody is signed in, without any request', async () => {
    const database = await databaseWithCache();
    const { auth } = fakeAuth(false);
    const doFetch = vi.fn();
    await expect(deleteMyAccount({ auth, database, fetch: doFetch as unknown as typeof fetch, mode: 'server' })).rejects.toBeInstanceOf(DeleteAccountError);
    expect(doFetch).not.toHaveBeenCalled();
  });
});

describe('delete my account (fake cloud, no Supabase)', () => {
  it('clears only this fake account cloud rows and files, never calls the network, then signs out', async () => {
    const database = await databaseWithCache();
    const { auth, signOut } = fakeAuth();
    const rowsStorage = createMemoryCloudStorage();
    const filesStorage = createMemoryCloudStorage();
    const as = (id: string) => ({ rows: createFakeCloudRows({ storage: rowsStorage, currentUserId: () => id }), files: createFakeCloudFiles({ storage: filesStorage, currentUserId: () => id }) });
    for (const id of ['user-a', 'user-b']) {
      const { rows, files } = as(id);
      await rows.insert({ id: `${id}-p`, name: 'n', description: '', pageCount: 1, projectUpdatedAt: 1, data: record(`${id}-p`) });
      await files.put(`${id}/${id}-p/img`, new Blob(['x'], { type: 'image/png' }));
    }
    const doFetch = vi.fn();
    await deleteMyAccount({
      auth,
      database,
      fetch: doFetch as unknown as typeof fetch,
      mode: 'fake',
      clearFakeCloud: (userId) => clearFakeCloudOf(userId, { rows: rowsStorage, files: filesStorage }),
    });
    expect(doFetch).not.toHaveBeenCalled();
    expect(await as('user-a').rows.list()).toEqual([]);
    expect(await as('user-a').files.list('user-a/')).toEqual([]);
    expect((await as('user-b').rows.list()).map((r) => r.id)).toEqual(['user-b-p']);
    expect(await as('user-b').files.list('user-b/')).toEqual(['user-b/user-b-p/img']);
    expect(signOut).toHaveBeenCalledOnce();
  });
});

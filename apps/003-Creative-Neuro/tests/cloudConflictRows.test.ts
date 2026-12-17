/** #325 — the fake cloud rows check the version atomically, like the database does. */
import { describe, it, expect } from 'vitest';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { createSeedProject } from '../src/store/seedData.ts';

const rowOf = (id: string, name: string) => {
  const seed = createSeedProject();
  const data = { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location: { kind: 'cloud' as const } };
  return { id, name, description: '', pageCount: 1, projectUpdatedAt: 5, data };
};

describe('#325 fake cloud rows: updateIfVersion', () => {
  it('succeeds only when the stored version equals the base version, and raises it', async () => {
    const rows = createFakeCloudRows({ storage: createMemoryCloudStorage(), currentUserId: () => 'alice' });
    await rows.insert(rowOf('c1', 'A'));
    expect(await rows.updateIfVersion(rowOf('c1', 'B'), 1)).toBe(2);
    expect(await rows.updateIfVersion(rowOf('c1', 'Stale'), 1)).toBeNull();
    expect((await rows.get('c1'))?.name).toBe('B');
  });

  it('touches nothing for a missing row or another account’s row', async () => {
    const storage = createMemoryCloudStorage();
    const bob = createFakeCloudRows({ storage, currentUserId: () => 'bob' });
    const alice = createFakeCloudRows({ storage, currentUserId: () => 'alice' });
    await bob.insert(rowOf('b1', 'Bob'));
    expect(await alice.updateIfVersion(rowOf('b1', 'Hijack'), 1)).toBeNull();
    expect(await alice.updateIfVersion(rowOf('none', 'X'), 1)).toBeNull();
    expect((await bob.get('b1'))?.name).toBe('Bob');
  });
});

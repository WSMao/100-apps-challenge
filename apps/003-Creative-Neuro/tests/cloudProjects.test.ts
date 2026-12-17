/**
 * #320 — The cloud Project Repository (ADR-0010), against the fake cloud rows (the system boundary
 * is the database; the fake enforces the same owner rule as the Row Level Security policies).
 */
import { describe, it, expect } from 'vitest';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createFakeCloudRows, createMemoryCloudStorage } from '../src/cloud/fakeCloudRows.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

const record = (id: string, name: string): ProjectRecord => {
  const seed = createSeedProject();
  return {
    ...seed.project,
    id,
    name,
    boards: seed.boards,
    pages: seed.pages,
    nodes: seed.nodes,
    edges: seed.edges,
    location: { kind: 'cloud' },
  };
};

/** Two accounts sharing one fake cloud database. */
function twoAccounts() {
  const storage = createMemoryCloudStorage();
  const as = (userId: string | null) => createCloudProjectRepository(createFakeCloudRows({ storage, currentUserId: () => userId }));
  return { alice: as('alice'), bob: as('bob'), signedOut: as(null) };
}

describe('#320 cloud Project Repository', () => {
  it('saves, loads, lists and deletes the owner’s projects', async () => {
    const { alice } = twoAccounts();
    await alice.save(record('c1', 'Alpha'));
    await alice.save(record('c2', 'Beta'));

    const loaded = await alice.load('c1');
    expect(loaded?.name).toBe('Alpha');
    expect(loaded?.location).toEqual({ kind: 'cloud' });
    expect(Object.keys(loaded!.nodes)).toEqual(Object.keys(record('c1', 'x').nodes));

    const summaries = await alice.list();
    expect(summaries.map((s) => s.name).sort()).toEqual(['Alpha', 'Beta']);
    expect(summaries[0]).toMatchObject({ locationKind: 'cloud', pageCount: expect.any(Number), updatedAt: expect.any(Number) });

    await alice.delete('c1');
    expect(await alice.load('c1')).toBeNull();
    expect((await alice.list()).map((s) => s.id)).toEqual(['c2']);
  });

  it('saving again replaces the project instead of adding another', async () => {
    const { alice } = twoAccounts();
    await alice.save(record('c1', 'Alpha'));
    await alice.save({ ...record('c1', 'Renamed'), description: 'notes' });
    const summaries = await alice.list();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({ name: 'Renamed', description: 'notes' });
  });

  it('never shows or opens another account’s project', async () => {
    const { alice, bob } = twoAccounts();
    await alice.save(record('c1', 'Alice only'));
    expect(await bob.load('c1')).toBeNull();
    expect(await bob.list()).toEqual([]);
  });

  it('cannot overwrite or delete another account’s project', async () => {
    const { alice, bob } = twoAccounts();
    await alice.save(record('c1', 'Alice only'));
    await expect(bob.save(record('c1', 'Hijacked'))).rejects.toThrow();
    await bob.delete('c1');
    expect((await alice.load('c1'))?.name).toBe('Alice only');
  });

  it('refuses everything when nobody is signed in', async () => {
    const { alice, signedOut } = twoAccounts();
    await alice.save(record('c1', 'Alice only'));
    await expect(signedOut.list()).rejects.toThrow();
    await expect(signedOut.load('c1')).rejects.toThrow();
    await expect(signedOut.save(record('c2', 'x'))).rejects.toThrow();
  });

  it('keeps a temporary preview node out of the cloud, like local storage does', async () => {
    const { alice } = twoAccounts();
    const rec = record('c1', 'Alpha');
    const [firstId] = Object.keys(rec.nodes);
    rec.nodes = { ...rec.nodes, 'convert-preview-1': { ...rec.nodes[firstId], id: 'convert-preview-1' } };
    await alice.save(rec);
    expect(Object.keys((await alice.load('c1'))!.nodes)).not.toContain('convert-preview-1');
  });
});

/**
 * #336 — undo the last MCP batch, repeatedly. An in-memory MCP client talks to the real server code, the real canvas tools,
 * a fake cloud database and an in-memory snapshot store (the Supabase side is checked in mcpUndoSupabase.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createNeuroMcpServer } from '../server/mcpServer';
import { createMemoryRequestLimiter } from '../server/mcpRequestLimit';
import { createMemoryUndoSnapshots, MCP_UNDO_LIMIT } from '../server/mcpUndoSnapshots';
import type { ProjectRecord } from '../src/types/projectRecord';
import { createMcpFunction } from '../server/mcpFunction';
import { cloudRecord, fakeCloud, fakeSupabase, mcpToken, rpcResultOf, SUPABASE_ENV } from './helpers/mcpFakes';

const textOf = (result: unknown): string => (result as { content: Array<{ text: string }> }).content[0].text;
const PROJECT = 'proj-1';

const blank = (id: string, titles: string[]): ProjectRecord => {
  const record = cloudRecord(id, 'Mine', 1_000, titles);
  const pages = Object.fromEntries(Object.entries(record.pages).map(([key, page]) => [key, { ...page, boardId: 'board-1', nodeIds: [], edgeIds: [] }]));
  const pageIds = Object.keys(pages);
  const board = { ...Object.values(record.boards)[0], id: 'board-1', pageIds, activePageId: pageIds[0] };
  return { ...record, nodes: {}, edges: {}, pages, pageIds, activePageId: pageIds[0], boards: { 'board-1': board }, boardIds: ['board-1'], activeBoardId: 'board-1' };
};

async function setup(options: { limit?: number; limiter?: ReturnType<typeof createMemoryRequestLimiter> } = {}) {
  const cloud = fakeCloud();
  await cloud.repositoryFor('user-1').save(blank(PROJECT, ['Intro', 'Second']));
  const store = createMemoryUndoSnapshots({ limit: options.limit });
  const connect = async (userId: string) => {
    const server = createNeuroMcpServer({ userId, clientId: 'claude-desktop', repository: cloud.repositoryFor(userId), snapshots: store.forUser(userId), limiter: options.limiter });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(clientSide);
    return (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  };
  const call = await connect('user-1');
  const labels = async () =>
    Object.values((await cloud.repositoryFor('user-1').load(PROJECT))!.nodes).map((n) => (n.data as { label: string }).label).sort();
  return { cloud, store, call, connect, labels };
}

describe('undoing MCP batches', () => {
  it('puts the project back to how it was before the last batch', async () => {
    const { call, labels } = await setup();
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    await call('create_shape', { projectId: PROJECT, text: 'Two' });
    expect(await labels()).toEqual(['One', 'Two']);
    const undone = await call('undo_last_change', { projectId: PROJECT });
    expect(undone.isError, textOf(undone)).toBeFalsy();
    expect(await labels()).toEqual(['One']);
  });

  it('can step back several times, down to the original project', async () => {
    const { call, labels } = await setup();
    for (const text of ['One', 'Two', 'Three']) await call('create_shape', { projectId: PROJECT, text });
    for (const expected of [['One', 'Two'], ['One'], []]) {
      expect((await call('undo_last_change', { projectId: PROJECT })).isError).toBeFalsy();
      expect(await labels()).toEqual(expected);
    }
  });

  it('says there is nothing to undo when nothing was kept', async () => {
    const { call } = await setup();
    const none = await call('undo_last_change', { projectId: PROJECT });
    expect(none.isError).toBe(true);
    expect(textOf(none)).toMatch(/nothing to undo/i);
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    await call('undo_last_change', { projectId: PROJECT });
    expect(textOf(await call('undo_last_change', { projectId: PROJECT }))).toMatch(/nothing to undo/i);
  });

  it('keeps no snapshot for a read, a failed batch or an unknown project', async () => {
    const { call, store } = await setup();
    expect(JSON.parse(textOf(await call('read_canvas', { projectId: PROJECT })))).toMatchObject({ saved: false });
    const f = await call('run_canvas_batch', { projectId: PROJECT, calls: [{ name: 'create_shape', args: { text: 'x' } }, { name: 'update_object', args: { id: 'nope', text: 'y' } }] });
    expect(await store.forUser('user-1').latest(PROJECT)).toBeNull();
    expect((await call('undo_last_change', { projectId: 'missing' })).isError).toBe(true);
  });

  it('keeps at most MCP_UNDO_LIMIT versions and drops the oldest', async () => {
    expect(MCP_UNDO_LIMIT).toBeGreaterThan(1);
    const { call, labels } = await setup({ limit: 2 });
    for (const text of ['One', 'Two', 'Three']) await call('create_shape', { projectId: PROJECT, text });
    await call('undo_last_change', { projectId: PROJECT });
    await call('undo_last_change', { projectId: PROJECT });
    expect(await labels()).toEqual(['One']); // the version before "One" was dropped
    expect(textOf(await call('undo_last_change', { projectId: PROJECT }))).toMatch(/nothing to undo/i);
    expect(await labels()).toEqual(['One']);
  });

  it('also undoes a new page, and choosing a target is no step to undo', async () => {
    const { call, cloud } = await setup();
    const repo = cloud.repositoryFor('user-1');
    const before = (await repo.load(PROJECT))!;
    const page = JSON.parse(textOf(await call('create_page', { projectId: PROJECT, title: 'Extra' }))).pageId;
    await call('choose_target', { projectId: PROJECT, pageId: page });
    expect((await repo.load(PROJECT))!.activePageId).toBe(before.activePageId);
    await call('undo_last_change', { projectId: PROJECT });
    expect(Object.keys((await repo.load(PROJECT))!.pages)).toEqual(Object.keys(before.pages));
    expect(textOf(await call('undo_last_change', { projectId: PROJECT }))).toMatch(/nothing to undo/i);
  });

  it('refuses, and changes nothing, when the project was edited in Neuro since the batch', async () => {
    const { call, cloud, labels } = await setup();
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    const repo = cloud.repositoryFor('user-1');
    await repo.save({ ...(await repo.load(PROJECT))!, name: 'Renamed by the user', updatedAt: 9_999 });
    const refused = await call('undo_last_change', { projectId: PROJECT });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/changed since/i);
    expect(await labels()).toEqual(['One']);
    expect((await repo.load(PROJECT))!.name).toBe('Renamed by the user');
    // The old versions can no longer be put back without overwriting the user's edit: they are not kept.
    expect(textOf(await call('undo_last_change', { projectId: PROJECT }))).toMatch(/nothing to undo/i);
  });

  it('goes on working after an undo and a new batch', async () => {
    const { call, labels } = await setup();
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    await call('undo_last_change', { projectId: PROJECT });
    await call('create_shape', { projectId: PROJECT, text: 'Other' });
    expect(await labels()).toEqual(['Other']);
    await call('undo_last_change', { projectId: PROJECT });
    expect(await labels()).toEqual([]);
  });

  it('keeps each user\'s versions to themselves', async () => {
    const { call, connect, labels } = await setup();
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    const other = await connect('user-2');
    const result = await other('undo_last_change', { projectId: PROJECT });
    expect(result.isError).toBe(true);
    expect(await labels()).toEqual(['One']);
  });

  it('counts an undo in the request limit', async () => {
    const { call } = await setup({ limiter: createMemoryRequestLimiter({ limit: 1 }) });
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    const limited = await call('undo_last_change', { projectId: PROJECT });
    expect(limited.isError).toBe(true);
    expect(textOf(limited)).toMatch(/request limit/i);
  });
});

describe('a snapshot that cannot be trusted', () => {
  // The snapshot store can be written by the user's own token, so what comes back is checked before it is saved.
  async function forge(record: unknown) {
    const { call, cloud, store } = await setup();
    const repo = cloud.repositoryFor('user-1');
    await repo.save(blank('other-project', ['Other']));
    await call('create_shape', { projectId: PROJECT, text: 'One' });
    const versioned = createRowsRepository(cloud);
    const current = (await versioned.loadVersioned(PROJECT))!;
    const mine = store.forUser('user-1');
    await mine.clear(PROJECT);
    await mine.add(PROJECT, record as ProjectRecord, current.version);
    return { call, repo };
  }
  const createRowsRepository = (cloud: ReturnType<typeof fakeCloud>) => cloud.repositoryFor('user-1') as unknown as import('../server/rowsProjectRepository').VersionedProjectRepository;

  it('restores into the project asked for, even when the kept record names another project', async () => {
    const { call, repo } = await forge({ ...blank('other-project', ['Forged']), name: 'Forged' });
    const otherBefore = (await repo.load('other-project'))!;
    const result = await call('undo_last_change', { projectId: PROJECT });
    expect(result.isError, textOf(result)).toBeFalsy();
    expect((await repo.load('other-project'))!.name).toBe(otherBefore.name);
    const restored = (await repo.load(PROJECT))!;
    expect([restored.id, restored.name]).toEqual([PROJECT, 'Forged']);
  });

  it('refuses a kept record that is not a project, saving nothing', async () => {
    const { call, repo } = await forge({ id: PROJECT, junk: true });
    const before = (await repo.load(PROJECT))!;
    const result = await call('undo_last_change', { projectId: PROJECT });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/not valid|invalid/i);
    expect(await repo.load(PROJECT)).toEqual(before);
  });
});

describe('over HTTP with authorization', () => {
  it('keeps the version per request for the verified user and undoes it in a later request', async () => {
    const cloud = fakeCloud();
    await cloud.repositoryFor('user-1').save(blank(PROJECT, ['Intro']));
    const store = createMemoryUndoSnapshots();
    const token = mcpToken('user-1'); // made once: the fake Supabase knows this exact string (a second call can fall into the next second)
    const supabase = fakeSupabase({ [token]: 'user-1' });
    const handle = createMcpFunction(SUPABASE_ENV, {
      fetch: supabase.fetch,
      createRepository: ({ userId }) => cloud.repositoryFor(userId),
      createLimiter: () => createMemoryRequestLimiter(),
      createSnapshots: ({ userId }) => store.forUser(userId),
    });
    const rpc = (id: number, name: string, args: Record<string, unknown>) =>
      handle(
        new Request('https://neuro.test/mcp', {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
        }),
      ).then(rpcResultOf);
    expect((await rpc(1, 'create_shape', { projectId: PROJECT, text: 'Over HTTP' })).result.isError).toBeFalsy();
    const undone = await rpc(2, 'undo_last_change', { projectId: PROJECT });
    expect(undone.result.isError, undone.result.content[0].text).toBeFalsy();
    expect(Object.keys((await cloud.repositoryFor('user-1').load(PROJECT))!.nodes)).toHaveLength(0);
  });
});

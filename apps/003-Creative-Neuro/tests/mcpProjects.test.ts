/**
 * #330 — what an MCP client sees after authorizing: the tool list (MCP format, every tool described) and the user's own
 * cloud projects with their pages, newest update first. An in-memory MCP client talks to the real server code; the cloud
 * is a fake shared by two accounts so isolation is visible. No network.
 */
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createMemoryRequestLimiter, type RequestLimiter } from '../server/mcpRequestLimit';
import { createNeuroMcpServer, type McpToolModule } from '../server/mcpServer';
import { createMcpFunction } from '../server/mcpFunction';
import { cloudRecord, fakeCloud, fakeSupabase, mcpToken, rpcResultOf, SUPABASE_ENV } from './helpers/mcpFakes';

async function connect(userId: string, cloud = fakeCloud(), modules?: McpToolModule[], extra: { limiter?: RequestLimiter; spy?: string[] } = {}) {
  const repository = cloud.repositoryFor(userId);
  // With `spy`, the names of the repository calls that read a WHOLE project are recorded.
  const watched = extra.spy
    ? (new Proxy(repository, {
        get: (target, key: string) =>
          key === 'load' || key === 'loadVersioned' ? (...args: unknown[]) => (extra.spy!.push(key), (target as never)[key](...args)) : (target as never)[key],
      }) as typeof repository)
    : repository;
  const server = createNeuroMcpServer({ userId, clientId: 'claude-desktop', repository: watched as never, limiter: extra.limiter }, modules);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientSide);
  return { client, cloud };
}

const textOf = (result: unknown): string => (result as { content: Array<{ text: string }> }).content[0].text;
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });

async function seed(cloud: ReturnType<typeof fakeCloud>, userId: string, records: ReturnType<typeof cloudRecord>[]) {
  for (const record of records) await cloud.repositoryFor(userId).save(record);
}

describe('MCP tool list', () => {
  it('lists tools in MCP format, each with a description', async () => {
    const { client } = await connect('user-1');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['list_projects', 'get_project']));
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('accepts tool groups from later tickets through the same seam', async () => {
    const extra: McpToolModule = (server, scope) =>
      server.registerTool('whoami', { description: 'Returns the signed-in user id.' }, async () => ({ content: [{ type: 'text' as const, text: scope.userId }] }));
    const { client } = await connect('user-1', fakeCloud(), [extra]);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['whoami']);
    expect(textOf(await call(client, 'whoami'))).toBe('user-1');
  });
});

describe('list_projects', () => {
  it('returns the user\'s cloud projects and their pages, most recently updated first', async () => {
    const { client, cloud } = await connect('user-1');
    await seed(cloud, 'user-1', [
      cloudRecord('older', 'Older project', 1_000, ['Intro']),
      cloudRecord('newest', 'Newest project', 3_000, ['First', 'Second']),
      cloudRecord('middle', 'Middle project', 2_000, ['Only']),
    ]);
    const { projects } = JSON.parse(textOf(await call(client, 'list_projects')));
    expect(projects.map((p: { id: string }) => p.id)).toEqual(['newest', 'middle', 'older']);
    expect(projects[0]).toMatchObject({ name: 'Newest project', pageCount: 2, updatedAt: new Date(3_000).toISOString() });
    expect(projects[0].pages.map((p: { title: string; order: number }) => [p.title, p.order])).toEqual([['First', 0], ['Second', 1]]);
  });

  it('never shows another user\'s projects', async () => {
    const cloud = fakeCloud();
    await seed(cloud, 'user-2', [cloudRecord('secret', 'Not yours', 5_000, ['Hidden'])]);
    await seed(cloud, 'user-1', [cloudRecord('mine', 'Mine', 1_000, ['A'])]);
    const { client } = await connect('user-1', cloud);
    const { projects } = JSON.parse(textOf(await call(client, 'list_projects')));
    expect(projects.map((p: { id: string }) => p.id)).toEqual(['mine']);
  });

  it('never shows a local project, even if a repository hands one over', async () => {
    const localOnly = {
      load: async (id: string) => cloudRecord(id, 'Local', 1),
      save: async () => {},
      delete: async () => {},
      list: async () => [{ id: 'local-1', name: 'Local', updatedAt: 9, pageCount: 1, locationKind: 'local' as const }],
    };
    const server = createNeuroMcpServer({ userId: 'u', clientId: 'c', repository: localOnly });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    const client = new Client({ name: 't', version: '1' });
    await client.connect(c);
    expect(JSON.parse(textOf(await call(client, 'list_projects')))).toEqual({ projects: [] });
  });

  it('returns an empty list for a user without cloud projects', async () => {
    const { client } = await connect('user-1');
    expect(JSON.parse(textOf(await call(client, 'list_projects')))).toEqual({ projects: [] });
  });
});

describe('list_projects without loading every whole project', () => {
  it('reads only the outline (pages included), never a whole project, and answers the same', async () => {
    const reads: string[] = [];
    const { client, cloud } = await connect('user-1', fakeCloud(), undefined, { spy: reads });
    await seed(cloud, 'user-1', [cloudRecord('a', 'A', 2_000, ['One', 'Two']), cloudRecord('b', 'B', 1_000, ['Only'])]);
    const { projects } = JSON.parse(textOf(await call(client, 'list_projects')));
    expect(reads).toEqual([]);
    expect(projects.map((p: { id: string }) => p.id)).toEqual(['a', 'b']);
    expect(projects[0]).toMatchObject({ name: 'A', pageCount: 2, updatedAt: new Date(2_000).toISOString() });
    expect(projects[0].pages.map((p: { title: string }) => p.title)).toEqual(['One', 'Two']);
  });
});

describe('the request limit covers the read tools too', () => {
  it.each([
    ['list_projects', {}],
    ['get_project', { projectId: 'p1' }],
  ])('%s counts as a request and is refused over the limit', async (name, args) => {
    const { client, cloud } = await connect('user-1', fakeCloud(), undefined, { limiter: createMemoryRequestLimiter({ limit: 1 }) });
    await seed(cloud, 'user-1', [cloudRecord('p1', 'Plan', 1_000, ['A'])]);
    expect((await call(client, name, args)).isError).toBeFalsy();
    const refused = await call(client, name, args);
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/request limit/i);
  });
});

describe('get_project', () => {
  it('returns one of the user\'s projects with its pages', async () => {
    const { client, cloud } = await connect('user-1');
    await seed(cloud, 'user-1', [cloudRecord('p1', 'Plan', 1_000, ['Page A', 'Page B'])]);
    const project = JSON.parse(textOf(await call(client, 'get_project', { projectId: 'p1' })));
    expect(project).toMatchObject({ id: 'p1', name: 'Plan', pageCount: 2 });
  });

  it('says clearly that a project that does not exist was not found', async () => {
    const { client } = await connect('user-1');
    const result = await call(client, 'get_project', { projectId: 'nope' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/not found/i);
  });

  it('treats another user\'s project exactly like a missing one', async () => {
    const cloud = fakeCloud();
    await seed(cloud, 'user-2', [cloudRecord('theirs', 'Theirs', 1_000, ['X'])]);
    const { client } = await connect('user-1', cloud);
    const result = await call(client, 'get_project', { projectId: 'theirs' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).not.toContain('Theirs');
  });
});

describe('over HTTP with a verified token', () => {
  it('lists the caller\'s projects, as the user Supabase resolved, not as anyone the client claims', async () => {
    const cloud = fakeCloud();
    await seed(cloud, 'user-1', [cloudRecord('mine', 'Mine', 1_000, ['A'])]);
    await seed(cloud, 'user-2', [cloudRecord('theirs', 'Theirs', 2_000, ['B'])]);
    const token = mcpToken('user-2'); // the claims say user-2, Supabase says the token belongs to user-1
    const handler = createMcpFunction(SUPABASE_ENV, {
      fetch: fakeSupabase({ [token]: 'user-1' }).fetch,
      createRepository: ({ userId }) => cloud.repositoryFor(userId),
      createLimiter: () => createMemoryRequestLimiter(),
    });
    const response = await handler(
      new Request('https://neuro.example/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'list_projects', arguments: {} } }),
      }),
    );
    expect(response.status).toBe(200);
    const message = await rpcResultOf(response);
    expect(JSON.parse(message.result.content[0].text).projects.map((p: { id: string }) => p.id)).toEqual(['mine']);
  });
});

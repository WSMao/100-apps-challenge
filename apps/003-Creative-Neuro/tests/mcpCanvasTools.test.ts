/**
 * #332 — drawing in cloud projects through MCP. An in-memory MCP client talks to the real server code, the real canvas
 * tools and a fake cloud database shared by two accounts. The built-in AI is the real `runChatResponse` with a scripted model,
 * so "same result through MCP as through the built-in AI" is checked by running the same calls both ways. No network.
 */
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createNeuroMcpServer } from '../server/mcpServer';
import { createMcpFunction } from '../server/mcpFunction';
import { createMemoryRequestLimiter, type RequestLimiter } from '../server/mcpRequestLimit';
import { createCloudAssetSource } from '../server/cloudAssetSource';
import type { VersionedProjectRepository } from '../server/rowsProjectRepository';
import { createCloudAssetStore } from '../src/cloud/cloudAssets';
import { createFakeCloudFiles, createMemoryCloudStorage } from '../src/cloud/fakeCloudFiles';
import { createProjectStore } from '../src/store/projectStore';
import { runChatResponse } from '../src/ai/chat/runChatResponse';
import { canvasToolDefinitions, type CanvasToolCall } from '../src/canvasTools/index';
import type { ChatModel } from '../src/ai/chat/types';
import type { ProjectRecord } from '../src/types/projectRecord';
import { cloudRecord, fakeCloud, fakeSupabase, mcpToken, rpcResultOf, SUPABASE_ENV } from './helpers/mcpFakes';

const textOf = (result: unknown): string => (result as { content: Array<{ text: string }> }).content[0].text;
const jsonOf = (result: unknown) => JSON.parse(textOf(result));

interface Options {
  limiter?: RequestLimiter;
  /** Wraps the user's repository, e.g. to change the cloud between a load and a save. */
  wrap?: (repository: VersionedProjectRepository) => VersionedProjectRepository;
  assets?: Parameters<typeof createNeuroMcpServer>[0]['assets'];
}

async function connect(userId: string, cloud = fakeCloud(), { limiter, wrap, assets }: Options = {}) {
  const repository = wrap ? wrap(cloud.repositoryFor(userId)) : cloud.repositoryFor(userId);
  const server = createNeuroMcpServer({ userId, clientId: 'claude-desktop', repository, limiter, assets });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientSide);
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
  return { client, cloud, call, repository: cloud.repositoryFor(userId) };
}

const PROJECT = 'proj-1';
/** A project with the given pages and nothing drawn on them. */
const blank = (id: string, titles: string[]): ProjectRecord => {
  const record = cloudRecord(id, 'Mine', 1_000, titles);
  const pages = Object.fromEntries(Object.entries(record.pages).map(([key, page]) => [key, { ...page, boardId: 'board-1', nodeIds: [], edgeIds: [] }]));
  const pageIds = Object.keys(pages);
  const board = { ...Object.values(record.boards)[0], id: 'board-1', pageIds, activePageId: pageIds[0] };
  return { ...record, nodes: {}, edges: {}, pages, pageIds, activePageId: pageIds[0], boards: { 'board-1': board }, boardIds: ['board-1'], activeBoardId: 'board-1' };
};
const seeded = async (userId = 'user-1', record: ProjectRecord = blank(PROJECT, ['Intro', 'Second'])) => {
  const cloud = fakeCloud();
  await cloud.repositoryFor(userId).save(record);
  return cloud;
};

/** What the canvas looks like without the ids the tools generate: comparable between two runs. */
function shapeOf(record: Pick<ProjectRecord, 'nodes' | 'edges'>) {
  const label = (id: string) => (record.nodes[id]?.data as { label?: string } | undefined)?.label ?? '';
  const nodes = Object.values(record.nodes)
    .map((n) => ({ type: n.type, label: (n.data as { label?: string }).label ?? '', x: n.position.x, y: n.position.y, w: n.width, h: n.height }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const edges = Object.values(record.edges).map((e) => ({ from: label(e.source), to: label(e.target), label: (e.data as { label?: string } | undefined)?.label }));
  return { nodes, edges };
}

/** The built-in AI: the real chat response loop with a model that answers with these calls once. */
async function builtInRun(record: ProjectRecord, calls: CanvasToolCall[]) {
  const store = createProjectStore();
  store.getState().setProject(record, record.pages, record.nodes, record.edges, record.boards);
  let answered = false;
  const model: ChatModel = { generate: async () => (answered ? { toolCalls: [] } : ((answered = true), { toolCalls: calls.map((c, i) => ({ id: `c${i}`, ...c })) })) };
  let batch: { ok: boolean; results: unknown[] } | undefined;
  await runChatResponse({ store, model, userText: 'draw', onEvent: (e) => e.type === 'toolBatch' && (batch = e.result) });
  const s = store.getState();
  return { batch: batch!, nodes: s.nodes, edges: s.edges };
}

describe('the tool list', () => {
  it('has every canvas tool except the Gemini ones, plus the MCP-only tools', async () => {
    const { client } = await connect('user-1');
    const names = (await client.listTools()).tools.map((t) => t.name);
    const gemini = ['generate_image', 'edit_image', 'convert_image_to_graphic'];
    for (const { name } of canvasToolDefinitions) expect(names.includes(name), name).toBe(!gemini.includes(name));
    expect(names).toEqual(expect.arrayContaining(['list_projects', 'get_project', 'run_canvas_batch', 'create_project', 'create_page', 'choose_target']));
  });

  it('describes each canvas tool with its own description and the project / Page it works on', async () => {
    const { client } = await connect('user-1');
    const tools = (await client.listTools()).tools;
    const shape = tools.find((t) => t.name === 'create_shape')!;
    expect(shape.description).toContain(canvasToolDefinitions.find((d) => d.name === 'create_shape')!.description);
    expect(Object.keys(shape.inputSchema.properties!)).toEqual(expect.arrayContaining(['projectId', 'pageId', 'shape', 'text']));
    expect(shape.inputSchema.required).toEqual(['projectId']);
  });
});

describe('drawing in a cloud project', () => {
  it('saves the drawing straight into the cloud project, without anything open', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const result = await call('create_shape', { projectId: PROJECT, text: 'Hello', x: 10, y: 20 });
    expect(result.isError).toBeFalsy();
    expect(jsonOf(result)).toMatchObject({ ok: true, saved: true });
    const saved = (await repository.load(PROJECT))!;
    expect(Object.values(saved.nodes).map((n) => (n.data as { label: string }).label)).toContain('Hello');
    expect(saved.location).toEqual({ kind: 'cloud' });
  });

  it('gives the same canvas through MCP as through the built-in AI, and saves it', async () => {
    const calls: CanvasToolCall[] = [
      { name: 'create_shape', args: { text: 'Start', x: 0, y: 0, ref: 'a' } },
      { name: 'create_shape', args: { text: 'End', x: 300, y: 0, ref: 'b', shape: 'diamond' } },
      { name: 'create_connector', args: { sourceId: 'a', targetId: 'b', label: 'then' } },
      { name: 'create_text', args: { text: 'A note', x: 0, y: 200 } },
      { name: 'create_diagram', args: { title: 'Flow', ref: 'd', x: 0, y: 400 } },
      { name: 'create_diagram_node', args: { diagramId: 'd', text: 'One', ref: 'n1' } },
      { name: 'create_diagram_node', args: { diagramId: 'd', text: 'Two', x: 300, y: 40, ref: 'n2' } },
      { name: 'create_diagram_connector', args: { diagramId: 'd', sourceId: 'n1', targetId: 'n2' } },
      { name: 'create_mindmap', args: { text: 'Centre', ref: 'm', x: 600, y: 0 } },
      { name: 'add_mindmap_children', args: { mindmapId: 'm', children: [{ text: 'Leaf' }] } },
    ];
    const base = blank(PROJECT, ['Intro']);
    const builtIn = await builtInRun(base, calls);
    expect(builtIn.batch.ok).toBe(true);

    const { call, repository } = await connect('user-1', await seeded('user-1', base));
    const result = await call('run_canvas_batch', { projectId: PROJECT, calls });
    expect(result.isError).toBeFalsy();
    const mcp = jsonOf(result);
    expect(mcp.results.map((r: { status: string }) => r.status)).toEqual(builtIn.batch.results.map((r) => (r as { status: string }).status));
    const saved = (await repository.load(PROJECT))!;
    expect(shapeOf(saved)).toEqual(shapeOf(builtIn));
    expect(Object.keys(saved.nodes).length).toBeGreaterThan(3);
  });

  it('applies a failed batch not at all and says which call failed', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const result = await call('run_canvas_batch', {
      projectId: PROJECT,
      calls: [{ name: 'create_shape', args: { text: 'x' } }, { name: 'update_object', args: { id: 'nope', text: 'y' } }],
    });
    expect(result.isError).toBe(true);
    expect(jsonOf(result)).toMatchObject({ ok: false, saved: false });
    expect(jsonOf(result).results.map((r: { status: string }) => r.status)).toEqual(['rolledBack', 'error']);
    expect(Object.keys((await repository.load(PROJECT))!.nodes)).toHaveLength(0);
  });

  it('draws on the Page asked for and leaves the Page the user has open alone', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const before = (await repository.load(PROJECT))!;
    const second = `${PROJECT}-page-2`;
    await call('create_shape', { projectId: PROJECT, pageId: second, text: 'On second' });
    const saved = (await repository.load(PROJECT))!;
    expect(saved.pages[second].nodeIds).toHaveLength(1);
    expect(saved.pages[`${PROJECT}-page-1`].nodeIds).toHaveLength(0);
    expect(saved.activePageId).toBe(before.activePageId);
    const bad = await call('create_shape', { projectId: PROJECT, pageId: 'nope' });
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toContain('Page "nope" does not exist');
  });

  it('refuses an argument the canvas tool does not know, as the built-in AI is refused', async () => {
    const { call } = await connect('user-1', await seeded());
    const result = await call('run_canvas_batch', { projectId: PROJECT, calls: [{ name: 'create_shape', args: { colour: 'red' } }] });
    expect(result.isError).toBe(true);
    expect(jsonOf(result).results[0].error).toContain('unknown argument "colour"');
  });
});

describe('reading', () => {
  it('reads the Page, or only the objects asked for, and does not save', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const made = jsonOf(await call('run_canvas_batch', { projectId: PROJECT, calls: [{ name: 'create_shape', args: { text: 'One', x: 0, y: 0 } }, { name: 'create_shape', args: { text: 'Two', x: 400, y: 0 } }] }));
    const [first] = made.results.map((r: { result: { id: string } }) => r.result.id);
    const versionBefore = (await repository.loadVersioned(PROJECT))!.version;

    const all = jsonOf(await call('read_canvas', { projectId: PROJECT }));
    expect(all.results[0].result.objects).toHaveLength(2);
    const some = jsonOf(await call('read_canvas', { projectId: PROJECT, ids: [first] }));
    expect(some.results[0].result.objects.map((o: { text: string }) => o.text)).toEqual(['One']);
    expect((await repository.loadVersioned(PROJECT))!.version).toBe(versionBefore);
  });

  it('reads one Diagram\'s inside and one MindMap\'s topics', async () => {
    const { call } = await connect('user-1', await seeded());
    const made = jsonOf(
      await call('run_canvas_batch', {
        projectId: PROJECT,
        calls: [
          { name: 'create_diagram', args: { title: 'Flow', ref: 'd' } },
          { name: 'create_diagram_node', args: { diagramId: 'd', text: 'Inside' } },
          { name: 'create_mindmap', args: { text: 'Centre', ref: 'm', x: 600, y: 0 } },
          { name: 'add_mindmap_children', args: { mindmapId: 'm', children: [{ text: 'Leaf' }] } },
        ],
      }),
    );
    const [diagramId, , mindmapId] = made.results.map((r: { result: { id: string } }) => r.result.id);
    const diagram = jsonOf(await call('read_canvas', { projectId: PROJECT, diagramId }));
    expect(JSON.stringify(diagram)).toContain('Inside');
    const mindmap = jsonOf(await call('read_canvas', { projectId: PROJECT, mindmapId }));
    expect(JSON.stringify(mindmap)).toContain('Leaf');
  });
});

describe('creating projects and Pages', () => {
  it('creates a project, adds a Page, chooses the target and draws in it', async () => {
    const { call, repository } = await connect('user-1');
    const created = jsonOf(await call('create_project', { name: 'From MCP' }));
    expect(created.name).toBe('From MCP');
    expect((await repository.load(created.projectId))).toMatchObject({ name: 'From MCP', location: { kind: 'cloud' } });

    const page = jsonOf(await call('create_page', { projectId: created.projectId, title: 'Sketch' }));
    expect(page.title).toBe('Sketch');
    expect((await repository.load(created.projectId))!.activePageId).toBe(created.pageId);

    expect(jsonOf(await call('choose_target', { projectId: created.projectId, pageId: page.pageId }))).toMatchObject({ projectId: created.projectId, pageId: page.pageId, title: 'Sketch' });
    // The AI passes the chosen Page on its calls; the Page the user sees is left alone.
    await call('create_shape', { projectId: created.projectId, pageId: page.pageId, text: 'Drawn' });
    const saved = (await repository.load(created.projectId))!;
    expect(saved.activePageId).toBe(created.pageId);
    expect(saved.pages[page.pageId].nodeIds).toHaveLength(1);
    expect(saved.pages[created.pageId].nodeIds).toHaveLength(0);
    // And it shows up for the user like any other project.
    expect(jsonOf(await call('list_projects')).projects.map((p: { id: string }) => p.id)).toContain(created.projectId);
  });

  it('choose_target writes nothing: no save, no new cloud version, no undo step, the user\'s Page stays', async () => {
    const { call, repository } = await connect('user-1', await seeded());
    const before = (await (repository as never as { loadVersioned(id: string): Promise<{ version: number; record: ProjectRecord }> }).loadVersioned(PROJECT))!;
    const other = `${PROJECT}-page-2`;
    const chosen = jsonOf(await call('choose_target', { projectId: PROJECT, pageId: other }));
    expect(chosen).toMatchObject({ projectId: PROJECT, pageId: other });
    const after = (await (repository as never as { loadVersioned(id: string): Promise<{ version: number; record: ProjectRecord }> }).loadVersioned(PROJECT))!;
    expect(after.version).toBe(before.version);
    expect(after.record.activePageId).toBe(before.record.activePageId);
  });

  it('refuses a Page that is not in the project when choosing the target', async () => {
    const { call } = await connect('user-1', await seeded());
    const result = await call('choose_target', { projectId: PROJECT, pageId: 'nope' });
    expect(result.isError).toBe(true);
  });
});

describe('Lock', () => {
  it('refuses a change to a locked object exactly as the built-in AI does, and saves nothing', async () => {
    const base = blank(PROJECT, ['Intro']);
    const setup = createProjectStore();
    setup.getState().setProject(base, base.pages, base.nodes, base.edges, base.boards);
    const first = await builtInRun(base, [{ name: 'create_shape', args: { text: 'Held', x: 0, y: 0 } }]);
    const id = Object.keys(first.nodes)[0];
    const locked: ProjectRecord = { ...base, nodes: { [id]: { ...first.nodes[id], locked: true, data: { ...first.nodes[id].data, locked: true } } }, pages: { [`${PROJECT}-page-1`]: { ...base.pages[`${PROJECT}-page-1`], nodeIds: [id] } } };
    const calls: CanvasToolCall[] = [{ name: 'update_object', args: { id, text: 'changed' } }];

    const builtIn = await builtInRun(locked, calls);
    const { call, repository } = await connect('user-1', await seeded('user-1', locked));
    const version = (await repository.loadVersioned(PROJECT))!.version;
    const result = await call('run_canvas_batch', { projectId: PROJECT, calls });
    expect(result.isError).toBe(true);
    const failed = jsonOf(result).results[0];
    expect(failed).toEqual(builtIn.batch.results[0]);
    expect(failed.locked).toMatchObject({ id });
    expect((await repository.loadVersioned(PROJECT))!.version).toBe(version);
  });
});

describe('whose projects', () => {
  it('cannot reach another user\'s project, to read or to draw', async () => {
    const cloud = await seeded('user-2');
    const { call } = await connect('user-1', cloud);
    for (const result of [
      await call('create_shape', { projectId: PROJECT, text: 'sneaky' }),
      await call('read_canvas', { projectId: PROJECT }),
      await call('create_page', { projectId: PROJECT }),
      await call('choose_target', { projectId: PROJECT, pageId: `${PROJECT}-page-1` }),
    ]) {
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('was not found among your cloud projects');
    }
    const owner = await connect('user-2', cloud);
    expect(Object.keys((await owner.repository.load(PROJECT))!.nodes)).toHaveLength(0);
  });

  it('cannot reach a project that is only on the user\'s device (it is not in the cloud)', async () => {
    const { call } = await connect('user-1');
    const result = await call('create_shape', { projectId: 'local-only-project', text: 'x' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('was not found among your cloud projects');
  });
});

describe('a cloud change in between', () => {
  it('does not overwrite it: nothing is saved and the error says to retry', async () => {
    const cloud = await seeded();
    let interfere = true;
    const { call, repository } = await connect('user-1', cloud, {
      wrap: (repo) => ({
        ...repo,
        // Someone else (the app in a browser tab) saves right after the batch loaded the project.
        loadVersioned: async (id) => {
          const loaded = await repo.loadVersioned(id);
          if (interfere && loaded) {
            interfere = false;
            await repo.saveIfVersion({ ...loaded.record, name: 'Renamed in the app' }, loaded.version);
          }
          return loaded;
        },
      }),
    });
    const result = await call('create_shape', { projectId: PROJECT, text: 'Mine' });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/changed in the cloud.*nothing was saved.*retry/is);
    const saved = (await repository.load(PROJECT))!;
    expect(saved.name).toBe('Renamed in the app');
    expect(Object.keys(saved.nodes)).toHaveLength(0);

    // The retry loads the newer version and works.
    expect((await call('create_shape', { projectId: PROJECT, text: 'Mine' })).isError).toBeFalsy();
    expect((await repository.load(PROJECT))!.name).toBe('Renamed in the app');
  });
});

describe('the request limit', () => {
  it('rejects calls over the limit with a clear error, and counts every tool', async () => {
    const limiter = createMemoryRequestLimiter({ limit: 2, windowMs: 60_000 });
    const { call, repository } = await connect('user-1', await seeded(), { limiter });
    expect((await call('read_canvas', { projectId: PROJECT })).isError).toBeFalsy();
    expect((await call('create_shape', { projectId: PROJECT, text: 'a' })).isError).toBeFalsy();
    const over = await call('create_shape', { projectId: PROJECT, text: 'b' });
    expect(over.isError).toBe(true);
    expect(textOf(over)).toBe('Request limit reached: at most 2 requests every 60 seconds. Wait a moment and try again.');
    expect(Object.keys((await repository.load(PROJECT))!.nodes)).toHaveLength(1);
  });

  it('counts only the window: later requests are allowed again', async () => {
    let now = 0;
    const limiter = createMemoryRequestLimiter({ limit: 1, windowMs: 1000, now: () => now });
    expect((await limiter.take()).allowed).toBe(true);
    expect((await limiter.take()).allowed).toBe(false);
    now = 2000;
    expect((await limiter.take()).allowed).toBe(true);
  });

  it('answers with a clear error when the limit cannot be checked', async () => {
    const limiter: RequestLimiter = { take: async () => { throw new Error('table missing'); } };
    const { call } = await connect('user-1', await seeded(), { limiter });
    const result = await call('create_shape', { projectId: PROJECT });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('could not check the request limit');
  });
});

describe('images', () => {
  it('places an image of the cloud project through create_image, from cloud files', async () => {
    const files = createFakeCloudFiles({ storage: createMemoryCloudStorage(), currentUserId: () => 'user-1' });
    await createCloudAssetStore(files, () => 'user-1').put({
      id: 'asset-1', projectId: PROJECT, mimeType: 'image/png', blob: new Blob(['x'], { type: 'image/png' }), fileName: 'cat.png', width: 40, height: 20, createdAt: 1,
    });
    const { call, repository } = await connect('user-1', await seeded(), { assets: createCloudAssetSource(files, 'user-1') });
    const result = await call('create_image', { projectId: PROJECT, assetId: 'asset-1' });
    expect(result.isError, textOf(result)).toBeFalsy();
    const saved = (await repository.load(PROJECT))!;
    expect(Object.values(saved.nodes).map((n) => n.type)).toEqual(['image']);
  });

  it('reports an unknown image as the built-in AI does', async () => {
    const { call } = await connect('user-1', await seeded());
    expect((await call('create_image', { projectId: PROJECT, assetId: 'missing' })).isError).toBe(true);
  });
});

describe('over HTTP with authorization', () => {
  const rpc = (token: string, id: number, method: string, params: unknown) =>
    new Request('https://neuro.test/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });

  it('draws for the verified user, counts the request, and uses no other service (no AI credit)', async () => {
    const cloud = await seeded('user-1');
    const supabase = fakeSupabase({ [mcpToken('user-1')]: 'user-1' });
    const limiter = createMemoryRequestLimiter({ limit: 5 });
    const handle = createMcpFunction(SUPABASE_ENV, { fetch: supabase.fetch, createRepository: ({ userId }) => cloud.repositoryFor(userId), createLimiter: () => limiter });
    const response = await handle(rpc(mcpToken('user-1'), 1, 'tools/call', { name: 'create_shape', arguments: { projectId: PROJECT, text: 'Over HTTP' } }));
    const body = await rpcResultOf(response);
    expect(body.result.isError).toBeFalsy();
    expect(JSON.parse(body.result.content[0].text)).toMatchObject({ ok: true, saved: true });
    expect(Object.values((await cloud.repositoryFor('user-1').load(PROJECT))!.nodes)).toHaveLength(1);
    // The only outside call was checking who the user is: no AI service was reached.
    expect(supabase.calls.every((url) => url.endsWith('/auth/v1/user'))).toBe(true);
  });
});

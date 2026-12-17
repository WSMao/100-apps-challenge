/**
 * #335 — the link to a project / Page and the PNG preview screenshot, through an in-memory MCP client against the real
 * server code, the real exporter, the real SVG-to-PNG renderer and a fake cloud shared by two accounts. No network.
 */
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createNeuroMcpServer } from '../server/mcpServer';
import { createMcpFunction } from '../server/mcpFunction';
import { createMemoryRequestLimiter } from '../server/mcpRequestLimit';
import { createCloudAssetSource } from '../server/cloudAssetSource';
import { createCloudAssetStore } from '../src/cloud/cloudAssets';
import { createFakeCloudFiles, createMemoryCloudStorage } from '../src/cloud/fakeCloudFiles';
import { PREVIEW_LIMITS } from '../server/mcpPreviewLimits';
import { renderSvgToPng } from '../server/svgToPng';
import { countPixels, decodePng, PNG_SIGNATURE } from './helpers/png';
import { shareableLink } from '../src/workspace/cloudLinks';
import type { ProjectRecord } from '../src/types/projectRecord';
import { cloudRecord, fakeCloud, fakeSupabase, mcpToken, rpcResultOf, SUPABASE_ENV } from './helpers/mcpFakes';

const APP = 'https://neuro.example';
const PROJECT = 'proj-1';

const textOf = (result: unknown): string => (result as { content: Array<{ type: string; text: string }> }).content.find((c) => c.type === 'text')!.text;

/** A project with the given pages and nothing drawn on them. */
const blank = (id: string, titles: string[]): ProjectRecord => {
  const record = cloudRecord(id, 'Mine', 1_000, titles);
  const pages = Object.fromEntries(Object.entries(record.pages).map(([key, page]) => [key, { ...page, boardId: 'board-1', nodeIds: [], edgeIds: [] }]));
  const pageIds = Object.keys(pages);
  const board = { ...Object.values(record.boards)[0], id: 'board-1', pageIds, activePageId: pageIds[0] };
  return { ...record, nodes: {}, edges: {}, pages, pageIds, activePageId: pageIds[0], boards: { 'board-1': board }, boardIds: ['board-1'], activeBoardId: 'board-1' };
};

const files = () => createFakeCloudFiles({ storage: createMemoryCloudStorage(), currentUserId: () => 'user-1' });

async function connect(userId = 'user-1', record: ProjectRecord = blank(PROJECT, ['Intro', 'Second']), cloudFiles = files(), limiter?: ReturnType<typeof createMemoryRequestLimiter>) {
  const cloud = fakeCloud();
  await cloud.repositoryFor(userId).save(record);
  const imageStore = createCloudAssetStore(cloudFiles, () => userId);
  const server = createNeuroMcpServer({
    userId,
    clientId: 'claude-desktop',
    repository: cloud.repositoryFor(userId) as never,
    appUrl: APP,
    limiter,
    assets: createCloudAssetSource(cloudFiles, userId),
    images: async (projectId, assetId) => {
      const asset = await imageStore.get(projectId, assetId);
      return asset?.blob ? { mimeType: asset.mimeType, blob: asset.blob } : null;
    },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientSide);
  return { client, call: (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) };
}

describe('get_link and the request limit', () => {
  it('counts as a request and is refused over the limit', async () => {
    const { call } = await connect('user-1', undefined, undefined, createMemoryRequestLimiter({ limit: 1 }));
    expect((await call('get_link', { projectId: PROJECT })).isError).toBeFalsy();
    const refused = await call('get_link', { projectId: PROJECT });
    expect(refused.isError).toBe(true);
    expect(textOf(refused)).toMatch(/request limit/i);
  });
});

describe('get_link', () => {
  it('returns the project link of the chosen Page, in the format the app opens', async () => {
    const { call } = await connect();
    const result = await call('get_link', { projectId: PROJECT, pageId: `${PROJECT}-page-2` });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result))).toEqual({ projectId: PROJECT, pageId: `${PROJECT}-page-2`, url: shareableLink(new URL(APP), PROJECT, `${PROJECT}-page-2`) });
    expect(JSON.parse(textOf(result)).url).toBe('https://neuro.example/?project=proj-1&page=proj-1-page-2');
  });

  it('links to the project\'s active Page when no Page is named', async () => {
    const { call } = await connect();
    expect(JSON.parse(textOf(await call('get_link', { projectId: PROJECT }))).url).toBe('https://neuro.example/?project=proj-1&page=proj-1-page-1');
  });

  it('refuses a Page that is not in the project, and a project that is not the user\'s', async () => {
    const { call } = await connect();
    expect((await call('get_link', { projectId: PROJECT, pageId: 'nope' })).isError).toBe(true);
    expect((await call('get_link', { projectId: 'someone-elses' })).isError).toBe(true);
  });
});

const imagesOf = (result: unknown) => (result as { content: Array<{ type: string; data?: string; mimeType?: string }> }).content.filter((c) => c.type === 'image');
const pngOf = (result: unknown) => {
  const [image] = imagesOf(result);
  expect(image.mimeType).toBe('image/png');
  return new Uint8Array(Buffer.from(image.data!, 'base64'));
};
const idOf = (result: unknown) => (JSON.parse(textOf(result)).results[0] as { result: { id: string } }).result.id;
const DARK_TEXT: [number, number, number] = [15, 23, 42];

describe('get_preview', () => {
  it('returns the Page as PNG image content', async () => {
    const { call } = await connect();
    await call('create_shape', { projectId: PROJECT, text: 'Hello', x: 0, y: 0 });
    const result = await call('get_preview', { projectId: PROJECT });
    expect(result.isError, JSON.stringify(result)).toBeFalsy();
    const bytes = pngOf(result);
    expect(PNG_SIGNATURE.every((b, i) => bytes[i] === b)).toBe(true);
    const { width, height } = decodePng(bytes);
    expect(Math.max(width, height)).toBeLessThanOrEqual(PREVIEW_LIMITS.longSide);
    expect(JSON.parse(textOf(result)).url).toBe('https://neuro.example/?project=proj-1&page=proj-1-page-1');
  });

  it('shows the text of the objects, in Traditional Chinese too', async () => {
    const { call } = await connect();
    await call('create_shape', { projectId: PROJECT, text: '流程圖開始', x: 0, y: 0 });
    expect(countPixels(decodePng(pngOf(await call('get_preview', { projectId: PROJECT }))), DARK_TEXT, 40)).toBeGreaterThan(80);
  });

  it('shows only the chosen objects, and only on the chosen Page', async () => {
    const { call } = await connect();
    const a = idOf(await call('create_shape', { projectId: PROJECT, text: '流程圖', x: 0, y: 0 }));
    await call('create_shape', { projectId: PROJECT, text: '流程圖開始結束', x: 0, y: 300 });
    const whole = decodePng(pngOf(await call('get_preview', { projectId: PROJECT })));
    const one = decodePng(pngOf(await call('get_preview', { projectId: PROJECT, objectIds: [a] })));
    expect(countPixels(one, DARK_TEXT, 40)).toBeLessThan(countPixels(whole, DARK_TEXT, 40));
    const other = decodePng(pngOf(await call('get_preview', { projectId: PROJECT, pageId: `${PROJECT}-page-2` })));
    expect(countPixels(other, DARK_TEXT, 40)).toBe(0);
  });

  it('refuses an unknown project, Page or object', async () => {
    const { call } = await connect();
    expect((await call('get_preview', { projectId: 'nope' })).isError).toBe(true);
    expect((await call('get_preview', { projectId: PROJECT, pageId: 'nope' })).isError).toBe(true);
    const result = await call('get_preview', { projectId: PROJECT, objectIds: ['nope'] });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('nope');
  });
});

describe('images of the cloud project in the preview', () => {
  const RED_SQUARE = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#ff0000"/></svg>`;
  const red = () => new Blob([renderSvgToPng(RED_SQUARE)], { type: 'image/png' });
  const withImage = async (blob: Blob, assetId = 'asset-1') => {
    const cloudFiles = files();
    await createCloudAssetStore(cloudFiles, () => 'user-1').put({ id: assetId, projectId: PROJECT, mimeType: 'image/png', blob, fileName: 'red.png', width: 20, height: 20, createdAt: 1 });
    const connected = await connect('user-1', blank(PROJECT, ['Intro']), cloudFiles);
    const placed = await connected.call('create_image', { projectId: PROJECT, assetId, x: 0, y: 0, width: 200 });
    expect(placed.isError, JSON.stringify(placed)).toBeFalsy();
    return connected;
  };
  const RED: [number, number, number] = [255, 0, 0];

  it('draws the image that is stored in the cloud', async () => {
    const { call } = await withImage(red());
    const png = decodePng(pngOf(await call('get_preview', { projectId: PROJECT })));
    expect(countPixels(png, RED)).toBeGreaterThan(500);
  });

  it('leaves out an image above the size limit and says so, instead of failing', async () => {
    const huge = new Blob([new Uint8Array(PREVIEW_LIMITS.maxImageBytes + 1)], { type: 'image/png' });
    const { call } = await withImage(huge);
    const result = await call('get_preview', { projectId: PROJECT });
    expect(result.isError).toBeFalsy();
    expect(countPixels(decodePng(pngOf(result)), RED)).toBe(0);
    expect(JSON.parse(textOf(result)).skippedImages).toEqual([{ assetId: 'asset-1', reason: 'too-large' }]);
  });

  it('leaves out an image whose file is gone from the cloud and says so', async () => {
    const cloudFiles = files();
    await createCloudAssetStore(cloudFiles, () => 'user-1').put({ id: 'asset-1', projectId: PROJECT, mimeType: 'image/png', blob: red(), createdAt: 1 });
    const { call } = await connect('user-1', blank(PROJECT, ['Intro']), cloudFiles);
    await call('create_image', { projectId: PROJECT, assetId: 'asset-1', x: 0, y: 0, width: 200 });
    await cloudFiles.remove((await cloudFiles.list('user-1/')).filter((path) => !path.endsWith('.meta.json')));
    const result = await call('get_preview', { projectId: PROJECT });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(textOf(result)).skippedImages).toEqual([{ assetId: 'asset-1', reason: 'missing' }]);
  });
});

describe('over HTTP with authorization', () => {
  const call = (token: string, name: string, args: Record<string, unknown>) =>
    new Request('https://neuro.test/mcp', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
  const TOKEN = mcpToken('user-1'); // made once: the fake Supabase knows this exact string
  const setup = async (env: Record<string, string> = SUPABASE_ENV) => {
    const cloud = fakeCloud();
    await cloud.repositoryFor('user-1').save(blank(PROJECT, ['Intro']));
    const supabase = fakeSupabase({ [TOKEN]: 'user-1' });
    const limiter = createMemoryRequestLimiter({ limit: 2 });
    return createMcpFunction(env, { fetch: supabase.fetch, createRepository: ({ userId }) => cloud.repositoryFor(userId), createLimiter: () => limiter });
  };

  it('links to the address the app is served from, and counts the link and the screenshot against the request limit', async () => {
    const handle = await setup();
    const link = await rpcResultOf(await handle(call(TOKEN, 'get_link', { projectId: PROJECT })));
    expect(JSON.parse(link.result.content[0].text).url).toBe('https://neuro.test/?project=proj-1&page=proj-1-page-1');
    const shot = await rpcResultOf(await handle(call(TOKEN, 'get_preview', { projectId: PROJECT })));
    expect(shot.result.content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' });
    const refused = await rpcResultOf(await handle(call(TOKEN, 'get_preview', { projectId: PROJECT })));
    expect(refused.result.isError).toBe(true);
  }, 30_000);

  it('uses MCP_PUBLIC_URL for links when the function does not see the public address', async () => {
    const handle = await setup({ ...SUPABASE_ENV, MCP_PUBLIC_URL: 'https://app.example.com/mcp' });
    const link = await rpcResultOf(await handle(call(TOKEN, 'get_link', { projectId: PROJECT })));
    expect(JSON.parse(link.result.content[0].text).url).toBe('https://app.example.com/?project=proj-1&page=proj-1-page-1');
  });
});

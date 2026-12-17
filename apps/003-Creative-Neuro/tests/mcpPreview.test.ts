/**
 * #335 — the link to a project / Page and the PNG preview screenshot, through an in-memory MCP client against the real
 * server code, the real exporter, the real SVG-to-PNG renderer and a fake cloud shared by two accounts. No network.
 */
import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createNeuroMcpServer } from '../server/mcpServer';
import { shareableLink } from '../src/workspace/cloudLinks';
import type { ProjectRecord } from '../src/types/projectRecord';
import { cloudRecord, fakeCloud } from './helpers/mcpFakes';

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

async function connect(userId = 'user-1', record: ProjectRecord = blank(PROJECT, ['Intro', 'Second'])) {
  const cloud = fakeCloud();
  await cloud.repositoryFor(userId).save(record);
  const server = createNeuroMcpServer({ userId, clientId: 'claude-desktop', repository: cloud.repositoryFor(userId) as never, appUrl: APP });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientSide);
  return { client, call: (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args }) };
}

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

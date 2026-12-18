/**
 * Fakes for the MCP server tests (#330): a Supabase that knows a few access tokens, and a cloud database shared by
 * several accounts so isolation can be tested. No network.
 */
import { createFakeCloudRows, createMemoryCloudStorage, type CloudStorage } from '../../src/cloud/fakeCloudRows.ts';
import { createRowsProjectRepository } from '../../server/rowsProjectRepository.ts';
import { createSeedProject } from '../../src/store/seedData.ts';
import type { ProjectRecord } from '../../src/types/projectRecord.ts';
import type { ProjectRepository } from '../../src/db/index.ts';

export const SUPABASE_ENV = { VITE_SUPABASE_URL: 'https://test-project.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_dummy' };

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An unsigned JWT-shaped token: the server never checks the signature itself, Supabase does. */
export function makeToken(claims: Record<string, unknown>): string {
  return `${base64url({ alg: 'ES256', typ: 'JWT' })}.${base64url(claims)}.signature`;
}

const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;

/** The access token an MCP client gets from Supabase's OAuth server: it carries the `client_id` claim. */
export const mcpToken = (userId: string, extra: Record<string, unknown> = {}) =>
  makeToken({ sub: userId, aud: 'authenticated', role: 'authenticated', client_id: 'claude-desktop', exp: inOneHour(), ...extra });

/** The token of an ordinary web sign-in: no `client_id`. */
export const webSessionToken = (userId: string) => makeToken({ sub: userId, aud: 'authenticated', role: 'authenticated', exp: inOneHour() });

/** Supabase `GET /auth/v1/user`: knows the tokens in `users` (token -> user id), refuses everything else. */
export function fakeSupabase(users: Record<string, string>, grants?: { has(userId: string, clientId: string): boolean }) {
  const calls: string[] = [];
  const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (!url.endsWith('/auth/v1/user')) return new Response('{}', { status: 404 });
    const token = (new Headers(init?.headers).get('authorization') ?? '').replace(/^Bearer /, '');
    const id = users[token];
    // A revoked grant ends the AI app's sessions: its token stops being accepted (#333).
    const clientId = (JSON.parse(Buffer.from(token.split('.')[1] ?? 'e30', 'base64url').toString('utf8')) as { client_id?: string }).client_id;
    if (id && grants && clientId && !grants.has(id, clientId)) return new Response('{}', { status: 401 });
    return id ? Response.json({ id }) : new Response('{}', { status: 401 });
  }) as unknown as typeof fetch;
  return { fetch: fetchFake, calls };
}

export const cloudRecord = (id: string, name: string, updatedAt: number, pageTitles: string[] = []): ProjectRecord => {
  const seed = createSeedProject();
  const firstPage = Object.values(seed.pages)[0];
  const pages = Object.fromEntries(
    pageTitles.map((title, order) => [`${id}-page-${order + 1}`, { ...firstPage, id: `${id}-page-${order + 1}`, projectId: id, title, name: title, order, nodeIds: [] }]),
  );
  const pageEntries = pageTitles.length > 0 ? pages : seed.pages;
  return { ...seed.project, id, name, updatedAt, boards: seed.boards, pages: pageEntries, nodes: seed.nodes, edges: seed.edges, location: { kind: 'cloud' } };
};

/** One fake cloud database holding several accounts' projects; `repositoryFor(user)` is that account's view of it. */
export function fakeCloud() {
  const storage: CloudStorage = createMemoryCloudStorage();
  const repositoryFor = (userId: string): ProjectRepository =>
    createRowsProjectRepository(createFakeCloudRows({ storage, currentUserId: () => userId }));
  return { storage, repositoryFor };
}

/** The JSON-RPC message in a Streamable HTTP answer: a plain JSON body (2026 clients) or one SSE `message` event (2025 clients). */
export async function rpcResultOf(response: Response): Promise<any> {
  const body = await response.text();
  const data = body.trimStart().startsWith('{') ? body : (/^data: (.*)$/m.exec(body)?.[1] ?? '');
  return JSON.parse(data);
}

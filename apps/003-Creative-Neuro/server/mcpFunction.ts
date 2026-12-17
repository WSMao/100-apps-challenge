/**
 * `/mcp` as a plain web `Request` -> `Response` function (#330), the same shape as `/api/ai` (ADR-0011 "降低綁定" 3): the Vercel
 * function (`api/mcp.ts`) and the Vite dev middleware (`server/viteMcpPlugin.ts`) both call it. No Vercel-only API.
 *
 * Environment (server only): `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (the project the web app signs in
 * against, so the app and `/mcp` always use the same accounts) and optionally `MCP_PUBLIC_URL` (public origin, when the
 * address the function sees is not the address clients use). No secret key: the server reads projects AS the user
 * with the user's own access token, so Row Level Security limits it.
 *
 * Supabase Auth is the OAuth authorization server. This function is the resource server: it answers 401 with a
 * `WWW-Authenticate` challenge pointing at the Protected Resource Metadata (`createOAuthMetadataFunction`), which names Supabase.
 */
import { createClient } from '@supabase/supabase-js';
import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  verifyBearerToken,
  type AuthInfo,
} from '@modelcontextprotocol/server';
import { createSupabaseCloudRows, type SupabaseDataClient } from '../src/cloud/supabaseCloudRows.ts';
import { createSupabaseCloudFiles, type SupabaseStorageClient } from '../src/cloud/supabaseCloudFiles.ts';
import type { ImageAssetSource } from '../src/canvasTools/index.ts';
import { createSupabaseUserResolver } from './aiProxyAuth';
import { createCloudAssetStore } from '../src/cloud/cloudAssets.ts';
import { createCloudAssetSource } from './cloudAssetSource';
import type { PreviewImageSource } from './previewSvg';
import { createMcpTokenVerifier, McpAuthUnavailableError, principalOf } from './mcpAuth';
import { createNeuroMcpServer, DEFAULT_TOOL_MODULES, type McpToolModule } from './mcpServer';
import { createSupabaseRequestLimiter, type RequestLimiter } from './mcpRequestLimit';
import { createSupabaseUndoSnapshots, type SupabaseSnapshotClient, type UndoSnapshots } from './mcpUndoSnapshots';
import type { SupabaseRpcClient } from './supabaseRpc';
import { createRowsProjectRepository, type VersionedProjectRepository } from './rowsProjectRepository';

export const MCP_PATH = '/mcp';
export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource';

export interface McpFunctionEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  MCP_PUBLIC_URL?: string;
}

export interface McpFunctionDeps {
  fetch: typeof fetch;
  /** The user's own cloud repository for one request; default: Supabase as that user. Replaced in tests. */
  createRepository?: (access: { token: string; userId: string }) => VersionedProjectRepository;
  /** The images of the user's cloud projects for one request; default: Supabase Storage as that user. Replaced in tests. */
  createAssetSource?: (access: { token: string; userId: string }) => ImageAssetSource;
  /** Reads one image of the user's cloud projects for the preview screenshot; default: Supabase Storage as that user. Replaced in tests. */
  createImageSource?: (access: { token: string; userId: string }) => PreviewImageSource;
  /** Counts the user's tool requests; default: the `mcp_requests` table as that user. Replaced in tests. */
  createLimiter?: (access: { token: string; userId: string }) => RequestLimiter;
  /** The previous versions kept for undo; default: the `mcp_undo_snapshots` table as that user. Replaced in tests. */
  createSnapshots?: (access: { token: string; userId: string }) => UndoSnapshots;
  /** Tool groups to register; default `DEFAULT_TOOL_MODULES`. */
  toolModules?: readonly McpToolModule[];
  now?: () => number;
}

const AUTHORIZE_FIRST =
  'Authorization required. Authorize this MCP server with your Creative-Neuro account from your AI app (it opens a sign-in page), then try again.';
const AUTHORIZATION_INVALID =
  'Your authorization is invalid, expired or was revoked. Authorize this MCP server with your Creative-Neuro account again.';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

const supabaseOf = (env: { VITE_SUPABASE_URL?: string; VITE_SUPABASE_PUBLISHABLE_KEY?: string }) => {
  const url = env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  return url && publishableKey ? { url, publishableKey } : null;
};

/** The public origin clients reach us at: `MCP_PUBLIC_URL`, else the origin of the request. */
const originOf = (env: McpFunctionEnv, request: Request): string => new URL(env.MCP_PUBLIC_URL?.trim() || request.url).origin;

const NOT_CONFIGURED = { error: 'server_error', error_description: 'MCP is not configured on this server: Supabase is not set up.' };

export function createMcpFunction(env: McpFunctionEnv, deps: McpFunctionDeps): (request: Request) => Promise<Response> {
  const supabase = supabaseOf(env);
  const modules = deps.toolModules ?? DEFAULT_TOOL_MODULES;
  // As the user: the publishable key plus the user's access token, so Row Level Security applies. Nothing persisted.
  const clientFor = (token: string) =>
    createClient(supabase!.url, supabase!.publishableKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  const createRepository =
    deps.createRepository ?? (({ token }) => createRowsProjectRepository(createSupabaseCloudRows(clientFor(token) as unknown as SupabaseDataClient)));
  const createAssetSource =
    deps.createAssetSource ??
    (({ token, userId }): ImageAssetSource => createCloudAssetSource(createSupabaseCloudFiles(clientFor(token) as unknown as SupabaseStorageClient), userId));
  const createImageSource =
    deps.createImageSource ??
    (({ token, userId }): PreviewImageSource => {
      const store = createCloudAssetStore(createSupabaseCloudFiles(clientFor(token) as unknown as SupabaseStorageClient), () => userId);
      return async (projectId, assetId) => {
        const asset = await store.get(projectId, assetId);
        return asset?.blob ? { mimeType: asset.mimeType, blob: asset.blob } : null;
      };
    });
  const createLimiter = deps.createLimiter ?? (({ token }) => createSupabaseRequestLimiter(clientFor(token) as unknown as SupabaseRpcClient));
  const createSnapshots = deps.createSnapshots ?? (({ token }) => createSupabaseUndoSnapshots(clientFor(token) as unknown as SupabaseSnapshotClient));

  return async (request) => {
    if (!supabase) return json(503, NOT_CONFIGURED);
    const verifier = createMcpTokenVerifier(createSupabaseUserResolver({ ...supabase, fetch: deps.fetch }), deps.now);
    const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(new URL(MCP_PATH, originOf(env, request)));

    let authInfo: AuthInfo;
    try {
      authInfo = await verifyBearerToken(request.headers.get('authorization'), { verifier, resourceMetadataUrl });
    } catch (error) {
      if (error instanceof McpAuthUnavailableError) {
        return json(503, { error: 'temporarily_unavailable', error_description: 'Neuro could not check your authorization right now. Try again in a moment.' });
      }
      // The SDK builds the 401 and its WWW-Authenticate challenge; we only replace the text with one that says what to do.
      const challenge = bearerAuthChallengeResponse(error, { resourceMetadataUrl });
      const reason = request.headers.has('authorization') ? AUTHORIZATION_INVALID : AUTHORIZE_FIRST;
      const original = (await challenge.json().catch(() => ({}))) as { error?: string };
      const headers: Record<string, string> = {};
      challenge.headers.forEach((value, name) => (headers[name] = value));
      delete headers['content-length'];
      return json(challenge.status, { error: original.error ?? 'invalid_token', error_description: reason }, headers);
    }

    const appUrl = originOf(env, request);
    const handler = createMcpHandler((ctx) => {
      const principal = principalOf(ctx.authInfo);
      const access = { token: authInfo.token, userId: principal.userId };
      return createNeuroMcpServer(
        { ...principal, repository: createRepository(access), assets: createAssetSource(access), limiter: createLimiter(access), snapshots: createSnapshots(access), appUrl, images: createImageSource(access) },
        modules,
      );
    });
    return handler.fetch(request, { authInfo });
  };
}

/**
 * `GET /.well-known/oauth-protected-resource[/mcp]` (RFC 9728): tells an MCP client where to authorize. The
 * authorization server is Supabase Auth's issuer; its own metadata lists registration, authorization and token endpoints.
 */
export function createOAuthMetadataFunction(env: McpFunctionEnv): (request: Request) => Response {
  const supabase = supabaseOf(env);
  return (request) => {
    const { pathname } = new URL(request.url);
    if (pathname !== PROTECTED_RESOURCE_PATH && pathname !== `${PROTECTED_RESOURCE_PATH}${MCP_PATH}`) return json(404, { error: 'not_found' });
    if (!supabase) return json(503, NOT_CONFIGURED);
    return json(
      200,
      {
        resource: new URL(MCP_PATH, originOf(env, request)).href,
        authorization_servers: [`${supabase.url}/auth/v1`],
        bearer_methods_supported: ['header'],
        resource_name: 'Creative-Neuro',
      },
      { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
    );
  };
}

/** The modules Vercel runs: the environment and `fetch` are read per request, never at import time. */
export function createMcpFunctionModule(): { fetch(request: Request): Promise<Response> } {
  return { fetch: (request) => createMcpFunction(process.env, { fetch })(request) };
}

export function createOAuthMetadataFunctionModule(): { fetch(request: Request): Promise<Response> } {
  return { fetch: async (request) => createOAuthMetadataFunction(process.env)(request) };
}

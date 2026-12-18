/**
 * Development shell of `/mcp` (#330): serves `/mcp` and `/.well-known/oauth-protected-resource` from the Vite dev server
 * (and `vite preview`) with the same core as the Vercel function (`server/mcpFunction.ts`). The Supabase project comes
 * from `.env.local` / `.env.development.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`). Without them `/mcp`
 * answers 503: the fake cloud lives in the browser's localStorage, which this Node process cannot reach, so `/mcp` in
 * development needs a (test) Supabase project.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Connect, type Plugin, type ResolvedConfig } from 'vite';
import { createMcpFunction, createOAuthMetadataFunction, MCP_PATH, PROTECTED_RESOURCE_PATH, type McpFunctionDeps } from './mcpFunction';

export interface McpPluginOptions {
  /** Replaces the network (tests). */
  fetch?: typeof fetch;
  /** Replaces the user's cloud repository (tests). */
  createRepository?: McpFunctionDeps['createRepository'];
  /** Replaces the request counting (tests). */
  createLimiter?: McpFunctionDeps['createLimiter'];
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function createMiddleware(config: ResolvedConfig, options: McpPluginOptions): Connect.NextHandleFunction {
  const env = loadEnv(config.mode, config.envDir || config.root, '');
  const mcp = createMcpFunction(env, { fetch: options.fetch ?? fetch, createRepository: options.createRepository, createLimiter: options.createLimiter });
  const metadata = createOAuthMetadataFunction(env);
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    void (async () => {
      // Connect strips the mount path from `req.url`; `originalUrl` keeps it.
      const original = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '/';
      const url = new URL(original, `http://${req.headers.host ?? 'localhost'}`);
      const method = req.method ?? 'GET';
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
      const request = new Request(url, { method, headers, body: body ? new Uint8Array(body) : undefined });
      const response = url.pathname === MCP_PATH ? await mcp(request) : metadata(request);
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    })().catch(next);
  };
}

export function mcpPlugin(options: McpPluginOptions = {}): Plugin {
  const mount = (server: { config: ResolvedConfig; middlewares: Connect.Server }) => {
    const middleware = createMiddleware(server.config, options);
    server.middlewares.use(MCP_PATH, middleware);
    server.middlewares.use(PROTECTED_RESOURCE_PATH, middleware);
  };
  return {
    name: 'creative-neuro-mcp',
    configureServer: (server) => mount(server),
    configurePreviewServer: (server) => mount(server),
  };
}

/**
 * Development shell of the AI proxy: serves `/api/ai` and its status check `/api/ai/status` from the
 * Vite dev server (and `vite preview`).
 *
 * The Key is read from the server environment as `GEMINI_API_KEY` (in development: the git-ignored
 * `.env.local`). It has no `VITE_` prefix, so Vite never bundles it into the front end. A change to
 * `.env.local` takes effect after restarting the dev server.
 *
 * Only signed-in requests are served (#318): see `./aiProxyAuth.ts` for how the token is verified.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Connect, type Plugin, type ResolvedConfig } from 'vite';
import { AI_PROXY_ENDPOINT } from '../src/ai/aiProxyContract';
import { proxyAiRequest } from './aiProxy';
import { createDevTokenVerifier, createSupabaseTokenVerifier, type AccessTokenVerifier } from './aiProxyAuth';

export interface AiProxyPluginOptions {
  /** Replaces the network call to Gemini (tests). Defaults to the global `fetch`. */
  fetch?: typeof fetch;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Who counts as signed in. The dev server (`allowFakeSignIn`) takes the fake sign-in's token only when
 * Supabase is not configured. `vite preview` serves a production build, so it never takes it.
 */
function chooseVerifier(env: Record<string, string>, doFetch: typeof fetch, allowFakeSignIn: boolean): AccessTokenVerifier {
  if (allowFakeSignIn) return createDevTokenVerifier(env, doFetch);
  const url = env.VITE_SUPABASE_URL?.trim();
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (url && publishableKey) return createSupabaseTokenVerifier({ url, publishableKey, fetch: doFetch });
  return async () => false;
}

function createMiddleware(config: ResolvedConfig, options: AiProxyPluginOptions, allowFakeSignIn: boolean): Connect.NextHandleFunction {
  const env = loadEnv(config.mode, config.envDir || config.root, '');
  const apiKey = env.GEMINI_API_KEY;
  const verifyAccessToken = chooseVerifier(env, options.fetch ?? fetch, allowFakeSignIn);
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    void (async () => {
      // Connect strips the mount path from `req.url`; `originalUrl` keeps it (e.g. /api/ai/status).
      const url = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
      const output = await proxyAiRequest(
        { method: req.method ?? 'GET', path: url.split('?')[0], bodyText: await readBody(req), authorization: req.headers.authorization },
        { apiKey, fetch: options.fetch ?? fetch, verifyAccessToken },
      );
      res.statusCode = output.status;
      for (const [name, value] of Object.entries(output.headers)) res.setHeader(name, value);
      res.end(output.bodyText);
    })().catch(next);
  };
}

export function aiProxyPlugin(options: AiProxyPluginOptions = {}): Plugin {
  return {
    name: 'creative-neuro-ai-proxy',
    configureServer(server) {
      server.middlewares.use(AI_PROXY_ENDPOINT, createMiddleware(server.config, options, true));
    },
    configurePreviewServer(server) {
      server.middlewares.use(AI_PROXY_ENDPOINT, createMiddleware(server.config, options, false));
    },
  };
}

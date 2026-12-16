/**
 * Development shell of the AI proxy: serves `/api/ai` and its status check `/api/ai/status` from the
 * Vite dev server (and `vite preview`).
 *
 * The Key is read from the server environment as `GEMINI_API_KEY` (in development: the git-ignored
 * `.env.local`). It has no `VITE_` prefix, so Vite never bundles it into the front end. A change to
 * `.env.local` takes effect after restarting the dev server.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Connect, type Plugin, type ResolvedConfig } from 'vite';
import { AI_PROXY_ENDPOINT } from '../src/ai/aiProxyContract';
import { proxyAiRequest } from './aiProxy';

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

function createMiddleware(config: ResolvedConfig, options: AiProxyPluginOptions): Connect.NextHandleFunction {
  const apiKey = loadEnv(config.mode, config.envDir || config.root, '').GEMINI_API_KEY;
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    void (async () => {
      // Connect strips the mount path from `req.url`; `originalUrl` keeps it (e.g. /api/ai/status).
      const url = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
      const output = await proxyAiRequest(
        { method: req.method ?? 'GET', path: url.split('?')[0], bodyText: await readBody(req) },
        { apiKey, fetch: options.fetch ?? fetch },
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
      server.middlewares.use(AI_PROXY_ENDPOINT, createMiddleware(server.config, options));
    },
    configurePreviewServer(server) {
      server.middlewares.use(AI_PROXY_ENDPOINT, createMiddleware(server.config, options));
    },
  };
}

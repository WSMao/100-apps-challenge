/**
 * Development shell of the delete-account function (#326): serves `POST /api/account/delete` from the Vite
 * dev server (and `vite preview`) with the same core as the Vercel function. Secrets come from the git-ignored * `.env.local` (the secret key variable has no `VITE_` prefix). Without Supabase variables nothing can be
 * deleted here: `pnpm dev` without Supabase uses a fake account whose deletion happens in the browser.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Connect, type Plugin, type ResolvedConfig } from 'vite';
import { createDeleteAccountFunction, type SecretClient } from './supabaseAccountBackend';
import { DELETE_ACCOUNT_ENDPOINT } from './deleteAccount';

export interface DeleteAccountPluginOptions {
  /** Replaces the network (tests). */
  fetch?: typeof fetch;
  /** Replaces the Supabase client made with the secret key (tests). */
  createSecretClient?: (url: string, key: string) => SecretClient;
}

function createMiddleware(config: ResolvedConfig, options: DeleteAccountPluginOptions): Connect.NextHandleFunction {
  const env = loadEnv(config.mode, config.envDir || config.root, '');
  const handler = createDeleteAccountFunction(env, options.fetch ?? fetch, options.createSecretClient);
  return (req: IncomingMessage, res: ServerResponse, next: Connect.NextFunction) => {
    void (async () => {
      const headers = new Headers();
      if (req.headers.authorization) headers.set('authorization', req.headers.authorization);
      const response = await handler(new Request(`http://localhost${DELETE_ACCOUNT_ENDPOINT}`, { method: req.method ?? 'GET', headers }));
      res.statusCode = response.status;
      response.headers.forEach((value, name) => res.setHeader(name, value));
      res.end(await response.text());
    })().catch(next);
  };
}

export function deleteAccountPlugin(options: DeleteAccountPluginOptions = {}): Plugin {
  return {
    name: 'creative-neuro-delete-account',
    configureServer(server) {
      server.middlewares.use(DELETE_ACCOUNT_ENDPOINT, createMiddleware(server.config, options));
    },
    configurePreviewServer(server) {
      server.middlewares.use(DELETE_ACCOUNT_ENDPOINT, createMiddleware(server.config, options));
    },
  };
}

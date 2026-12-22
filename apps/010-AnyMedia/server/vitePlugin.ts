import type { Plugin } from 'vite';
import { loadConfig } from './config.ts';
import { createRequestHandler } from './requestHandler.ts';

/** `pnpm dev`: the service's API inside the Vite dev server, so one process and one origin. */
export function localServicePlugin(): Plugin {
  return {
    name: 'anymedia-local-service',
    configureServer(server) {
      const { ytDlpPath, ffmpegPath } = loadConfig();
      const handle = createRequestHandler({ ytDlpPath, ffmpegPath });
      server.middlewares.use((req, res, next) => (req.url?.startsWith('/api/') ? void handle(req, res) : next()));
    },
  };
}

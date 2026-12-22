import type { Plugin } from 'vite';
import { loadConfig } from './config.ts';
import { createRequestHandler } from './requestHandler.ts';

/** `pnpm dev`: the service's API inside the Vite dev server, so one process and one origin. */
export function localServicePlugin(): Plugin {
  return {
    name: 'anymedia-local-service',
    configureServer(server) {
      const { ytDlpPath, ffmpegPath, outputDir, dataDir } = loadConfig();
      const handle = createRequestHandler({ ytDlpPath, ffmpegPath, outputDir, dataDir });
      // Jobs run in their own process groups, which the terminal's signals do not reach.
      const interrupted = () => void handle.stop().finally(() => process.exit());
      for (const signal of ['SIGINT', 'SIGHUP'] as const) process.once(signal, interrupted);
      server.httpServer?.once('close', () => {
        for (const signal of ['SIGINT', 'SIGHUP'] as const) process.off(signal, interrupted);
        void handle.stop();
      });
      server.middlewares.use((req, res, next) => (req.url?.startsWith('/api/') ? void handle(req, res) : next()));
    },
  };
}

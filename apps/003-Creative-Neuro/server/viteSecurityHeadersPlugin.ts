/**
 * Sends the production security headers (`./securityHeaders.ts`) from `vite preview`, which serves the
 * built app. Not applied to `vite dev` (hot reload needs inline scripts the policy forbids).
 */
import type { Plugin } from 'vite';
import { SECURITY_HEADERS } from './securityHeaders';

export function securityHeadersPlugin(): Plugin {
  return {
    name: 'creative-neuro-security-headers',
    configurePreviewServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const { key, value } of SECURITY_HEADERS) res.setHeader(key, value);
        next();
      });
    },
  };
}

/**
 * Build-time narrowing of the Content-Security-Policy (review fix for #275). The header (`securityHeaders.ts`,
 * mirrored in vercel.json) has to allow `https://*.supabase.co` because vercel.json cannot read the project's URL
 * from the environment. The build knows `VITE_SUPABASE_URL`, so it adds a <meta http-equiv="Content-Security-Policy">
 * allowing only 'self' and that exact origin. A browser enforces every policy it receives (header and meta), so the
 * effective connect-src is the intersection. Not configured: no meta (the sign-in screen refuses to run anyway).
 */
import { loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';

export function connectSrcMetaTags(env: Record<string, string | undefined>): HtmlTagDescriptor[] {
  const url = env.VITE_SUPABASE_URL;
  if (!url) return [];
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return [];
  }
  if (origin === 'null') return [];
  return [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: `connect-src 'self' ${origin}` },
      injectTo: 'head-prepend',
    },
  ];
}

export function cspMetaPlugin(): Plugin {
  let env: Record<string, string | undefined> = {};
  return {
    name: 'creative-neuro-csp-meta',
    apply: 'build',
    configResolved(config) {
      env = { ...loadEnv(config.mode, config.envDir || config.root, 'VITE_'), ...process.env };
    },
    transformIndexHtml() {
      return connectSrcMetaTags(env);
    },
  };
}

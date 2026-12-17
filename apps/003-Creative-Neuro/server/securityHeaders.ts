/**
 * The website's security headers (#319): ONE definition. `vercel.json` repeats it for Vercel (a test keeps
 * the two equal) and `vite preview` applies it directly, so the real-browser check loads the built app
 * with exactly what production sends.
 *
 * Content-Security-Policy, as far as the built app allows:
 * - scripts: only the app's own files (no inline, no eval).
 * - styles: own files plus inline styles (the Mermaid text editor, CodeMirror, injects <style> elements; checked: without 'unsafe-inline' it is blocked).
 * - images: own, `data:` and `blob:` (imported and exported pictures), and https (a picture can be pasted by URL).
 * - connect: the app itself (`/api/*`) and Supabase. `*.supabase.co` because `vercel.json` cannot read the
 *   project's URL from the environment; Preview and Production projects both live there. The build then narrows it
 *   to the exact project: `viteCspMetaPlugin.ts` adds a CSP <meta> (`connect-src 'self' <VITE_SUPABASE_URL origin>`),
 *   and a browser enforces the header and the meta together.
 * - workers: own and `blob:` (the auto-layout engine runs in a Web Worker).
 * - media: `blob:` (voice recordings).
 * Signing in with Google is a full-page redirect, so it needs no extra source.
 */
export interface SecurityHeader {
  key: string;
  value: string;
}

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS: SecurityHeader[] = [
  { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'microphone=(self), camera=(), geolocation=()' },
];

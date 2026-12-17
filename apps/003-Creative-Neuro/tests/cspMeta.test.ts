/**
 * Review fix (#275): the header allows `connect-src https://*.supabase.co` because vercel.json cannot read the
 * project's URL. The build adds a CSP <meta> that narrows connect-src to the app plus the exact configured
 * Supabase origin (browsers enforce both policies), and adds nothing when Supabase is not configured.
 * The build-level proof (the real dist/index.html) is in cloudBuildSafety.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { connectSrcMetaTags, cspMetaPlugin } from '../server/viteCspMetaPlugin';

describe('CSP meta for the configured Supabase project', () => {
  it('narrows connect-src to self plus the exact Supabase origin (no path, no wildcard)', () => {
    const tags = connectSrcMetaTags({ VITE_SUPABASE_URL: 'https://abcdwxyz.supabase.co/' });
    expect(tags).toHaveLength(1);
    expect(tags[0].tag).toBe('meta');
    expect(tags[0].attrs).toEqual({ 'http-equiv': 'Content-Security-Policy', content: "connect-src 'self' https://abcdwxyz.supabase.co" });
    expect(tags[0].injectTo).toBe('head-prepend');
  });

  it('adds nothing when Supabase is not configured, or the URL is not valid', () => {
    expect(connectSrcMetaTags({})).toEqual([]);
    expect(connectSrcMetaTags({ VITE_SUPABASE_URL: '' })).toEqual([]);
    expect(connectSrcMetaTags({ VITE_SUPABASE_URL: 'not a url' })).toEqual([]);
  });

  it('only applies to builds (the dev server needs inline scripts the policy forbids)', () => {
    expect(cspMetaPlugin().apply).toBe('build');
  });
});

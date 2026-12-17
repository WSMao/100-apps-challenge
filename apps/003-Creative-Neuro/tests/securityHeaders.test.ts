/**
 * #319 — security headers. One shared definition (`server/securityHeaders.ts`) feeds both `vercel.json`
 * (what Vercel sends) and `vite preview` (what the real-browser check loads), so they cannot drift.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { preview, type PreviewServer } from 'vite';
import { SECURITY_HEADERS } from '../server/securityHeaders';
import { securityHeadersPlugin } from '../server/viteSecurityHeadersPlugin';
import { plainFetch } from './helpers/plainHttp';

const header = (name: string) => SECURITY_HEADERS.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value ?? '';
const directive = (name: string) =>
  header('content-security-policy').split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? '';

describe('security headers', () => {
  it('Content-Security-Policy only loads the app\'s own code', () => {
    expect(directive('script-src')).toBe("script-src 'self'");
    expect(directive('default-src')).toBe("default-src 'self'");
    expect(directive('object-src')).toBe("object-src 'none'");
    expect(directive('base-uri')).toBe("base-uri 'self'");
    expect(header('content-security-policy')).not.toMatch(/unsafe-eval/);
  });

  it('connect-src allows only the app itself and Supabase', () => {
    expect(directive('connect-src')).toBe("connect-src 'self' https://*.supabase.co");
  });

  it('forbids being embedded by other sites, and sends HSTS and the usual defaults', () => {
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
    expect(header('strict-transport-security')).toMatch(/^max-age=\d{8,}; includeSubDomains/);
    expect(header('x-content-type-options')).toBe('nosniff');
    expect(header('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });

  it('vercel.json sends exactly the shared definition for every path', () => {
    const config = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../vercel.json'), 'utf8'));
    const rule = config.headers.find((r: { source: string }) => r.source === '/(.*)');
    expect(rule.headers).toEqual(SECURITY_HEADERS);
  });
});

describe('vite preview', () => {
  let server: PreviewServer | undefined;
  let root: string | undefined;
  afterEach(async () => {
    await (server as unknown as { close(): Promise<void> } | undefined)?.close();
    server = undefined;
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  it('applies the same headers to pages served from the production build', async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'neuro-headers-'));
    fs.mkdirSync(path.join(root, 'dist'));
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html><title>t</title>');
    server = await preview({ root, configFile: false, logLevel: 'silent', plugins: [securityHeadersPlugin()], preview: { host: '127.0.0.1', port: 0 } });
    const address = server.httpServer.address();
    if (!address || typeof address === 'string') throw new Error('no port');

    const response = await plainFetch(`http://127.0.0.1:${address.port}/`);

    for (const { key, value } of SECURITY_HEADERS) expect(response.headers.get(key)).toBe(value);
  });
});

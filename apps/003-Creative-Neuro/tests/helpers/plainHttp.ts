/**
 * `fetch` for tests that start a throw-away local server on a random port. Node's global `fetch` keeps
 * connections alive and pools them by address; the OS soon hands the same port to the NEXT test's server, and a
 * request on the previous server's dead pooled connection then hangs until the test times out. A plain
 * `http.request` with `agent: false` opens and closes one connection per request.
 */
import http from 'node:http';

export function plainFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = http.request(url, { method: init.method ?? 'GET', headers: init.headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
        resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 0, headers }));
      });
      res.on('error', reject);
    });
    request.on('error', reject);
    request.end(init.body);
  });
}

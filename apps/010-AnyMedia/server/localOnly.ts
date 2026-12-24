import type { IncomingMessage } from 'node:http';

/**
 * Whether a request comes from this app's own page (or a local non-browser client).
 * Listening on loopback is not enough: any website the user visits can make their browser
 * call 127.0.0.1, directly or through a domain name rebound to it.
 */
export function isOwnRequest(req: IncomingMessage): boolean {
  const own = ['127.0.0.1', 'localhost'].map((name) => `${name}:${req.socket.localPort}`);
  const { host, origin } = req.headers;
  const fetchSite = req.headers['sec-fetch-site'];
  if (!host || !own.includes(host)) return false;
  if (origin !== undefined && !own.some((address) => origin === `http://${address}`)) return false;
  return fetchSite === undefined || fetchSite === 'same-origin' || fetchSite === 'none';
}

import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { pipeline } from 'node:stream';
import { isPublicAddress } from './publicAddress.ts';

export interface MediaSource {
  url: string;
  /** What yt-dlp says to send so the site will serve the file. */
  headers?: Record<string, string>;
}

export const relayPrefix = '/api/preview/';

// Cookies and anything else the browser or yt-dlp carries stay here.
const forwarded = ['user-agent', 'referer', 'accept', 'accept-language'];
const returned = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
// Only media comes back through this origin: never a page or script, and never a playlist,
// whose entries the browser would then fetch wherever they point.
const mediaType = /^(video\/(?!.*mpegurl)|audio\/(?!.*(mpegurl|scpls))|application\/octet-stream)/i;
const maxRedirects = 5;
// Some sites now and then leave a connection hanging and answer the next one at once. The last
// try waits long, for a site that is only slow.
const answerTimeoutsMs = [5_000, 5_000, 30_000];

class AddressNotAllowed extends Error {}

function requestHeaders(source: MediaSource, range: string | undefined): Record<string, string> {
  const fromSource = Object.entries(source.headers ?? {}).filter(([name]) => forwarded.includes(name.toLowerCase()));
  return { ...Object.fromEntries(fromSource), ...(range ? { range } : {}) };
}

type AddressRule = (address: string) => boolean;

/** DNS lookup that only hands out allowed addresses, so the check applies to the one connected to. */
function guardedLookup(allows: AddressRule): LookupFunction {
  return (hostname, options, callback) =>
    lookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '');
      if (!addresses.every(({ address }) => allows(address))) return callback(new AddressNotAllowed(), '');
      if (options.all) callback(null, addresses);
      else callback(null, addresses[0]!.address, addresses[0]!.family);
    });
}

function ask(address: string, headers: Record<string, string>, allows: AddressRule, timeout: number): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const url = new URL(address);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // An address written as a number is never looked up, so it is checked here.
    if (!['http:', 'https:'].includes(url.protocol) || (isIP(host) && !allows(host))) {
      return reject(new AddressNotAllowed());
    }
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const outgoing = request(url, { headers, lookup: guardedLookup(allows), timeout }, (response) => {
      // Only the wait for an answer is limited: a paused player leaves the file idle for long.
      outgoing.setTimeout(0);
      resolve(response);
    });
    outgoing.on('timeout', () => outgoing.destroy(new Error('the site stopped answering')));
    outgoing.on('error', reject).end();
  });
}

async function open(address: string, headers: Record<string, string>, allows: AddressRule): Promise<IncomingMessage> {
  for (const [attempt, timeout] of answerTimeoutsMs.entries()) {
    try {
      return await ask(address, headers, allows, timeout);
    } catch (error) {
      if (error instanceof AddressNotAllowed || attempt === answerTimeoutsMs.length - 1) throw error;
    }
  }
  throw new Error('unreachable');
}

/** `open`, following redirects by hand so every hop passes the same checks. */
async function openFile(address: string, headers: Record<string, string>, allows: AddressRule): Promise<IncomingMessage> {
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await open(address, headers, allows);
    const { location } = response.headers;
    if (location && response.statusCode! >= 300 && response.statusCode! < 400) {
      response.destroy();
      address = new URL(location, address).href;
      continue;
    }
    const status = response.statusCode!;
    const isFile = [200, 206].includes(status) && mediaType.test(response.headers['content-type'] ?? '');
    if (isFile || status === 416) return response;
    response.destroy();
    throw new Error('the site did not answer with media');
  }
  throw new Error('too many redirects');
}

/**
 * Streams video files the service itself learned about from yt-dlp. A caller names one by an
 * id the service made up, never by address.
 */
export function createMediaRelay(allows: AddressRule = isPublicAddress) {
  const sources = new Map<string, MediaSource>();
  return {
    register(source: MediaSource): string {
      const id = randomUUID();
      sources.set(id, source);
      return relayPrefix + id;
    },
    async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
      const source = sources.get(req.url!.slice(relayPrefix.length));
      if (!source) {
        res.writeHead(404).end();
        return;
      }
      try {
        const upstream = await openFile(source.url, requestHeaders(source, req.headers.range), allows);
        // Seeking makes the browser drop one request for the next, sometimes before the site has answered.
        if (res.destroyed) {
          upstream.destroy();
          return;
        }
        const headers = returned.flatMap((name) => (upstream.headers[name] ? [[name, upstream.headers[name]]] : []));
        // A range the file does not have: the status says it all, so the site's body is dropped.
        if (upstream.statusCode === 416) {
          upstream.destroy();
          res.writeHead(416, { 'content-range': upstream.headers['content-range'] }).end();
          return;
        }
        res.writeHead(upstream.statusCode!, { ...Object.fromEntries(headers), 'x-content-type-options': 'nosniff' });
        pipeline(upstream, res, () => {});
      } catch {
        res.writeHead(502).end();
      }
    },
  };
}

export type MediaRelay = ReturnType<typeof createMediaRelay>;

import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A stand-in for a video site's file server. */
export interface FakeMediaSite {
  url: string;
  /** Every request received, oldest first. */
  requests: { path: string; headers: IncomingHttpHeaders }[];
  /** Answers `path` with a file, honouring `Range`. */
  file(path: string, content: Buffer, contentType?: string): string;
  handle(path: string, respond: (res: ServerResponse) => void): string;
  close(): Promise<void>;
}

export async function createFakeMediaSite(): Promise<FakeMediaSite> {
  const routes = new Map<string, (res: ServerResponse, headers: IncomingHttpHeaders) => void>();
  const requests: FakeMediaSite['requests'] = [];
  const server = createServer((req, res) => {
    requests.push({ path: req.url!, headers: req.headers });
    const route = routes.get(req.url!);
    if (route) route(res, req.headers);
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    requests,
    file(path, content, contentType = 'video/mp4') {
      routes.set(path, (res, { range }) => {
        const wanted = range?.match(/^bytes=(\d+)-(\d*)$/);
        const headers = { 'content-type': contentType, 'accept-ranges': 'bytes' };
        if (!wanted) {
          res.writeHead(200, { ...headers, 'content-length': content.length }).end(content);
          return;
        }
        const start = Number(wanted[1]);
        const end = wanted[2] ? Math.min(Number(wanted[2]), content.length - 1) : content.length - 1;
        res
          .writeHead(206, {
            ...headers,
            'content-length': end - start + 1,
            'content-range': `bytes ${start}-${end}/${content.length}`,
          })
          .end(content.subarray(start, end + 1));
      });
      return url + path;
    },
    handle(path, respond) {
      routes.set(path, respond);
      return url + path;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

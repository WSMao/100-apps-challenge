import { request } from 'node:http';
import { networkInterfaces } from 'node:os';
import { connect } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'ok', formats: [] }) });
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  service = await startService({ ytDlpPath: ytDlp.path });
});
afterEach(() => service.close());

/** `fetch` will not let a caller forge Host or Origin, so these go through `node:http`. */
function send(headers: Record<string, string>, url = 'https://www.youtube.com/watch?v=x') {
  return new Promise<number>((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: service.address.port,
        method: 'POST',
        path: '/api/video-info',
        headers: { 'content-type': 'application/json', ...headers },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify({ url }));
  });
}

const port = () => service.address.port;

describe('who may use the service', () => {
  it('listens on the loopback interface only', async () => {
    expect(service.address.address).toBe('127.0.0.1');

    const outside = Object.values(networkInterfaces())
      .flat()
      .find((i) => i?.family === 'IPv4' && !i.internal);
    if (!outside) return;
    const reachable = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: outside.address, port: port(), timeout: 1000 });
      socket.on('connect', () => resolve(true));
      socket.on('error', () => resolve(false));
      socket.on('timeout', () => resolve(false));
      socket.on('close', () => socket.destroy());
    });
    expect(reachable).toBe(false);
  });

  it.each(['127.0.0.1', 'localhost'])('accepts its own page opened at %s', async (host) => {
    expect(
      await send({ host: `${host}:${port()}`, origin: `http://${host}:${port()}`, 'sec-fetch-site': 'same-origin' }),
    ).toBe(200);
  });

  it.each<[string, () => Record<string, string>]>([
    ['another website', () => ({ origin: 'https://evil.example' })],
    ['another local app', () => ({ origin: `http://127.0.0.1:${port() + 1}` })],
    ['a sandboxed page', () => ({ origin: 'null' })],
    ['a cross-site request without an Origin', () => ({ 'sec-fetch-site': 'cross-site' })],
    ['a same-site request from another port', () => ({ 'sec-fetch-site': 'same-site' })],
    ['a domain name rebound to this computer', () => ({ host: `evil.example:${port()}` })],
    ['a form post that needs no preflight', () => ({ 'content-type': 'text/plain' })],
  ])('refuses %s without running yt-dlp', async (_who, headers) => {
    const before = (await ytDlp.calls()).length;

    expect(await send(headers())).toBe(403);
    expect(await ytDlp.calls()).toHaveLength(before);
  });
});

describe('handing the address to yt-dlp', () => {
  it('passes it as one argument after "--", so nothing in it reaches a shell or becomes an option', async () => {
    const hostile = 'https://www.youtube.com/watch?v=x;touch$IFS/tmp/pwned&a=`id`|$(id)';

    await send({}, hostile);

    const args = (await ytDlp.calls()).at(-1)!;
    expect(args.at(-1)).toBe(new URL(hostile).href);
    expect(args.at(-2)).toBe('--');
    expect(args).toEqual(
      expect.arrayContaining(['--dump-single-json', '--no-playlist', '--flat-playlist', '--ignore-config']),
    );
  });
});

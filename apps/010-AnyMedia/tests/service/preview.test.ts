import type { ServerResponse } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VideoInfoResponse } from '../../shared/api.ts';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeMediaSite, type FakeMediaSite } from '../support/fakeMediaSite.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { post } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let site: FakeMediaSite;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  site = await createFakeMediaSite();
  // The stand-in site lives on this computer, which the relay otherwise refuses to reach.
  service = await startService({ ytDlpPath: ytDlp.path, relayAllowsAddress: (address) => address === '127.0.0.1' });
});
afterEach(async () => {
  await service.close();
  await site.close();
});

async function previewOf(dump: object) {
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'x', ...dump }) });
  const response = await post(service, '/api/video-info', { url: 'https://videos.test/watch' });
  return ((await response.json()) as VideoInfoResponse).video.preview;
}

describe('choosing how to preview a video', () => {
  it('names the YouTube video for the embedded player', async () => {
    expect(await previewOf({ extractor_key: 'Youtube', id: 'aqz-KE-bpKQ' })).toMatchObject({
      youtubeId: 'aqz-KE-bpKQ',
    });
  });

  it('does not use the embedded player for a video that forbids embedding', async () => {
    const preview = await previewOf({ extractor_key: 'Youtube', id: 'aqz-KE-bpKQ', playable_in_embed: false });

    expect(preview.youtubeId).toBeNull();
  });
});

describe('the small pictures for the timeline', () => {
  /** As yt-dlp lists YouTube's: 128 pictures, 25 to a sheet. */
  const sheets = (extra: object = {}) => ({
    ...{ format_id: 'sb1', ext: 'mhtml', vcodec: 'none', acodec: 'none', width: 160, height: 90, fps: 0.2, rows: 5, columns: 5 },
    fragments: [
      { url: 'https://i.ytimg.com/0.jpg', duration: 125 },
      { url: 'https://i.ytimg.com/1.jpg', duration: 15 },
    ],
    ...extra,
  });

  it('describes each sheet, the last one only as large as it is', async () => {
    const larger = sheets({ format_id: 'sb0', width: 320, height: 180 });
    expect((await previewOf({ formats: [sheets({ height: 45, width: 80 }), sheets(), larger] })).film).toEqual({
      sheets: [
        { url: 'https://i.ytimg.com/0.jpg', columns: 5, rows: 5, pictures: 25 },
        { url: 'https://i.ytimg.com/1.jpg', columns: 3, rows: 1, pictures: 3 },
      ],
      secondsPerPicture: 5,
      ratio: 160 / 90,
    });
  });

  it('does without them when they are not described well enough', async () => {
    expect((await previewOf({ formats: [sheets({ fragments: [{ url: 'file:///etc/passwd', duration: 5 }] })] })).film).toBeNull();
    expect((await previewOf({ formats: [sheets({ rows: undefined })] })).film).toBeNull();
    expect((await previewOf({})).film).toBeNull();
  });
});

/** A progressive (single-file) format as yt-dlp lists it. */
const fileAt = (url: string, extra: object = {}) => ({
  url,
  protocol: 'http',
  ext: 'mp4',
  ...extra,
});

const clip = Buffer.from('0123456789abcdef');

describe('relaying a video that has no embedded player', () => {
  it('streams the file through the service', async () => {
    const preview = await previewOf({ extractor_key: 'XVideos', formats: [fileAt(site.file('/v.mp4', clip))] });

    const response = await fetch(service.url + preview.relayPath);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('video/mp4');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(clip);
  });

  it('passes a seek (Range request) on to the site', async () => {
    const preview = await previewOf({ formats: [fileAt(site.file('/v.mp4', clip))] });

    const response = await fetch(service.url + preview.relayPath, { headers: { range: 'bytes=10-13' } });

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 10-13/16');
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(await response.text()).toBe('abcd');
  });

  it("sends the headers yt-dlp says the site needs, and none of the browser's", async () => {
    const http_headers = { 'User-Agent': 'yt-dlp-agent', Referer: 'https://www.xvideos.com/' };
    const preview = await previewOf({ formats: [fileAt(site.file('/v.mp4', clip), { http_headers })] });

    await (await fetch(service.url + preview.relayPath, { headers: { cookie: 'local=secret' } })).arrayBuffer();

    expect(site.requests.at(-1)!.headers).toMatchObject({
      'user-agent': 'yt-dlp-agent',
      referer: 'https://www.xvideos.com/',
    });
    expect(site.requests.at(-1)!.headers.cookie).toBeUndefined();
  });
});

describe('which file is relayed', () => {
  const relayed = async (formats: object[]) => {
    const preview = await previewOf({ formats });
    if (!preview.relayPath) return null;
    return (await fetch(service.url + preview.relayPath)).text();
  };
  const named = (name: string, extra: object = {}) => fileAt(site.file(`/${name}`, Buffer.from(name)), extra);

  it('takes the sharpest file with picture and sound up to 720p', async () => {
    const formats = [
      named('360', { height: 360 }),
      named('720', { height: 720 }),
      named('1080', { height: 1080 }),
      named('video-only', { height: 720, acodec: 'none' }),
      named('audio-only', { vcodec: 'none' }),
    ];

    expect(await relayed(formats)).toBe('720');
  });

  it('takes the last listed (best) file when the site gives no heights', async () => {
    expect(await relayed([named('mp4-low'), named('mp4-high')])).toBe('mp4-high');
  });

  it('offers nothing when the site only has playlists or formats a browser cannot play', async () => {
    const formats = [
      named('index.m3u8', { protocol: 'm3u8_native' }),
      named('manifest.mpd', { protocol: 'http_dash_segments' }),
      named('v.flv', { ext: 'flv' }),
      fileAt('file:///etc/passwd'),
    ];

    expect(await relayed(formats)).toBeNull();
  });
});

describe('the relay is not an open proxy', () => {
  it('plays only what a lookup found: an address cannot be asked for', async () => {
    const address = site.file('/secret.mp4', clip);

    for (const path of [
      `/api/preview/${encodeURIComponent(address)}`,
      `/api/preview/${address}`,
      `/api/preview/?url=${encodeURIComponent(address)}`,
      '/api/preview/00000000-0000-0000-0000-000000000000',
    ]) {
      expect((await fetch(service.url + path)).status, path).toBe(404);
    }
    expect(site.requests).toHaveLength(0);
  });

  it('refuses another website', async () => {
    const preview = await previewOf({ formats: [fileAt(site.file('/v.mp4', clip))] });

    const foreign: Record<string, string>[] = [{ origin: 'https://evil.example' }, { 'sec-fetch-site': 'cross-site' }];
    for (const headers of foreign) {
      expect((await fetch(service.url + preview.relayPath, { headers })).status).toBe(403);
    }
    expect(site.requests).toHaveLength(0);
  });

  it.each([
    ['this computer by name', 'http://localhost'],
    ['another loopback address', 'http://127.0.0.2'],
    ['IPv6 loopback', 'http://[::1]'],
    ['IPv4 written as IPv6', 'http://[::ffff:10.0.0.1]'],
    ['a home network', 'http://192.168.1.1'],
    ['a private network', 'http://10.0.0.1'],
    ['a cloud metadata address', 'http://169.254.169.254'],
    ['the unspecified address', 'http://0.0.0.0'],
  ])('will not reach %s, even when a lookup names it', async (_what, origin) => {
    // Only the default rule here: nothing on this computer or its networks is reachable.
    await service.close();
    service = await startService({ ytDlpPath: ytDlp.path });
    const port = new URL(site.url).port;
    const preview = await previewOf({ formats: [fileAt(`${origin}:${port}/v.mp4`)] });

    expect((await fetch(service.url + preview.relayPath)).status).toBe(502);
    expect(site.requests).toHaveLength(0);
  });
});

describe('what the site answers with', () => {
  const relay = async (address: string) => {
    const preview = await previewOf({ formats: [fileAt(address)] });
    return fetch(service.url + preview.relayPath);
  };
  const redirectTo = (from: string, location: string) =>
    site.handle(from, (res) => res.writeHead(302, { location }).end());

  it('follows a redirect to an allowed address', async () => {
    site.file('/cdn/v.mp4', clip);

    const response = await relay(redirectTo('/v.mp4', '/cdn/v.mp4'));

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(clip);
  });

  it.each([
    ['a private address', 'http://10.0.0.1/admin'],
    ['another port of another host on this computer', 'http://127.0.0.2:80/'],
    ['a local file', 'file:///etc/passwd'],
  ])('will not be redirected to %s', async (_what, location) => {
    const response = await relay(redirectTo('/v.mp4', location));

    expect(response.status).toBe(502);
    expect(await response.text()).toBe('');
  });

  it('asks again when the connection breaks before an answer', async () => {
    let broken = 0;
    const address = site.handle('/v.mp4', (res) => {
      if (broken++ < 2) res.destroy();
      else res.writeHead(200, { 'content-type': 'video/mp4' }).end(clip);
    });

    const response = await relay(address);

    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(clip);
  });

  it('gives up on a redirect loop', async () => {
    const response = await relay(redirectTo('/v.mp4', '/v.mp4'));

    expect(response.status).toBe(502);
    expect(site.requests.length).toBeLessThanOrEqual(6);
  });

  it.each([
    ['a web page', 'text/html'],
    ['a playlist', 'application/vnd.apple.mpegurl'],
    ['an audio-style playlist', 'audio/x-mpegurl'],
    ['JSON', 'application/json'],
    ['a scriptable image', 'image/svg+xml'],
  ])('does not pass %s through', async (_what, type) => {
    const response = await relay(site.file('/v.mp4', Buffer.from('<script>alert(1)</script>'), type));

    expect(response.status).toBe(502);
    expect(await response.text()).toBe('');
  });

  it('tells the browser not to guess a different type', async () => {
    const response = await relay(site.file('/v.mp4', clip, 'application/octet-stream'));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('reports a link that has expired without passing the error page on', async () => {
    const expired = site.handle('/v.mp4', (res) => res.writeHead(403, { 'content-type': 'text/html' }).end('denied'));

    const response = await relay(expired);

    expect(response.status).toBe(502);
    expect(await response.text()).toBe('');
  });

  it('lets go of the site when the browser has left before it answers, as when seeking quickly', async () => {
    const complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
    let answer: ServerResponse | undefined;
    const slow = site.handle('/slow.mp4', (res) => void (answer = res));
    const preview = await previewOf({ formats: [fileAt(slow)] });
    const browser = new AbortController();
    const left = fetch(service.url + preview.relayPath, { signal: browser.signal }).catch(() => {});
    await vi.waitFor(() => expect(answer).toBeDefined());

    browser.abort();
    await left;
    await new Promise((resolve) => setTimeout(resolve, 100));
    const closed = new Promise((resolve) => answer!.on('close', () => resolve('closed')));
    // More than fits in the buffers, so it never finishes unless it is cut off.
    answer!.writeHead(200, { 'content-type': 'video/mp4' }).write(Buffer.alloc(8 * 1024 * 1024));

    expect(await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 2000, 'still open'))])).toBe('closed');
    expect(complaints).not.toHaveBeenCalled();
    complaints.mockRestore();
  });

  it('answers a seek past the end of the file with 416', async () => {
    const short = site.handle('/v.mp4', (res) => res.writeHead(416, { 'content-range': 'bytes */16' }).end());

    const response = await relay(short);

    expect(response.status).toBe(416);
    expect(response.headers.get('content-range')).toBe('bytes */16');
  });
});

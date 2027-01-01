import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { VideoInfoResponse } from '../../shared/api.ts';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';
import { post } from '../support/serviceClient.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;

beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
});
afterAll(() => ytDlp.remove());
beforeEach(async () => {
  service = await startService({ ytDlpPath: ytDlp.path });
});
afterEach(() => service.close());

const lookUp = (url: unknown) => post(service, '/api/video-info', { url });

const youtubeDump = {
  title: 'Big Buck Bunny',
  thumbnail: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg',
  duration: 635,
  fps: 60,
  formats: [
    { format_id: 'sb0', vcodec: 'none', acodec: 'none', height: 180 },
    { format_id: '140', vcodec: 'none', acodec: 'mp4a.40.2' },
    { format_id: '136', vcodec: 'avc1', height: 720 },
    { format_id: '137', vcodec: 'avc1', height: 1080 },
    { format_id: '247', vcodec: 'vp9', height: 720 },
    { format_id: '18', vcodec: 'avc1', acodec: 'mp4a.40.2', height: 360 },
  ],
};

describe('looking up a video', () => {
  it('returns title, thumbnail, duration and the available qualities, highest first', async () => {
    await ytDlp.respond({ stdout: JSON.stringify(youtubeDump) });

    const response = await lookUp('https://www.youtube.com/watch?v=aqz-KE-bpKQ');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      video: {
        url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        title: 'Big Buck Bunny',
        thumbnailUrl: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg',
        durationSeconds: 635,
        fps: 60,
        qualities: [{ height: 1080 }, { height: 720 }, { height: 360 }],
        preview: { youtubeId: null, relayPath: null, film: null },
        videosInPost: 1,
      },
    });
  });
});

it('says how many videos the post has, when there are several', async () => {
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'x', videos_in_post: 4 }) });

  const response = await lookUp('https://www.threads.com/t/x');

  expect(((await response.json()) as VideoInfoResponse).video.videosInPost).toBe(4);
  expect((await ytDlp.calls()).at(-1)).toContain('--plugin-dirs');
});

it('names the qualities of an upright video by its shorter side, as sites do', async () => {
  const formats = [[1080, 1920], [720, 1280]].map(([width, height]) => ({ vcodec: 'avc1', width, height }));
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'x', formats }) });

  const response = await lookUp('https://videos.test/upright');

  expect(await response.json()).toMatchObject({ video: { qualities: [{ height: 1080 }, { height: 720 }] } });
});

describe('saying why a video cannot be fetched', () => {
  const failWith = (stderr: string) => ytDlp.respond({ stderr, exitCode: 1 });
  const reasonFor = async (url = 'https://www.youtube.com/watch?v=x') => {
    const response = await lookUp(url);
    const body = (await response.json()) as { error: { code: string; message: string } };
    return { status: response.status, ...body.error };
  };

  // stderr lines as yt-dlp words them
  it.each([
    ['unsupported_url', 'ERROR: Unsupported URL: https://example.com/drm-login-unavailable', '不支援'],
    ['login_required', 'ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users.', '登入'],
    ['login_required', 'ERROR: [youtube] x: Private video. Sign in if you\'ve been granted access to this video', '登入'],
    ['login_required', 'ERROR: [youtube] x: Join this channel to get access to members-only content like this video', '登入'],
    ['login_required', 'ERROR: [vimeo] 1: This video is only available for registered users. Use --cookies for the authentication', '登入'],
    ['unavailable', 'ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader', '無法取得'],
    ['unavailable', 'ERROR: [XVideos] 1: Unable to download webpage: HTTP Error 404: Not Found', '無法取得'],
    ['unsupported_url', 'ERROR: [Threads] x: There is no video in this post', '這篇貼文沒有影片'],
    ['unavailable', 'ERROR: [Threads] x: This post is not available without an account, or was removed', '無法取得'],
    ['drm_protected', 'ERROR: [youtube] x: This video is DRM protected', 'DRM'],
    ['drm_protected', 'ERROR: [DRM] The requested site is known to use DRM protection. It will NOT be supported.', 'DRM'],
    ['extraction_failed', 'ERROR: [youtube] x: Unable to extract player response', 'yt-dlp'],
  ])('reports %s for "%s"', async (code, stderr, wording) => {
    await failWith(stderr);

    const reason = await reasonFor();

    expect(reason.status).toBe(422);
    expect(reason.code).toBe(code);
    expect(reason.message).toContain(wording);
  });
});

describe('other lookups that cannot succeed', () => {
  const reasonOf = async (response: Response) => {
    const body = (await response.json()) as { error: { code: string; message: string } };
    return { status: response.status, ...body.error };
  };

  it('reports DRM when every video format of the page is DRM-protected', async () => {
    await ytDlp.respond({
      stdout: JSON.stringify({ title: 'x', formats: [{ vcodec: 'avc1', height: 1080, has_drm: true }] }),
    });

    expect((await reasonOf(await lookUp('https://www.youtube.com/watch?v=x'))).code).toBe('drm_protected');
  });

  it('reports a playlist address as unsupported', async () => {
    await ytDlp.respond({ stdout: JSON.stringify({ _type: 'playlist', title: 'Mix', entries: [] }) });

    const reason = await reasonOf(await lookUp('https://www.youtube.com/playlist?list=PL1'));

    expect(reason).toMatchObject({ status: 422, code: 'unsupported_url' });
    expect(reason.message).toContain('單一影片');
  });

  it('reports a live stream as unavailable, naming the reason', async () => {
    await ytDlp.respond({ stdout: JSON.stringify({ title: 'Live', is_live: true, formats: [] }) });

    const reason = await reasonOf(await lookUp('https://www.youtube.com/watch?v=live'));

    expect(reason.code).toBe('unavailable');
    expect(reason.message).toContain('直播');
  });

  it.each([['not a url'], [''], [undefined], ['file:///etc/passwd'], ['--exec=rm']])(
    'refuses %j without running yt-dlp',
    async (url) => {
      const before = (await ytDlp.calls()).length;

      const reason = await reasonOf(await lookUp(url));

      expect(reason).toMatchObject({ status: 400, code: 'invalid_url' });
      expect(await ytDlp.calls()).toHaveLength(before);
    },
  );

  it('refuses a body that is not JSON', async () => {
    const response = await fetch(`${service.url}/api/video-info`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });

    expect(await reasonOf(response)).toMatchObject({ status: 400, code: 'invalid_url' });
  });

  it('says how to install yt-dlp when it is missing', async () => {
    await service.close();
    service = await startService({ ytDlpPath: '/nonexistent/yt-dlp' });

    const reason = await reasonOf(await lookUp('https://www.youtube.com/watch?v=x'));

    expect(reason).toMatchObject({ status: 503, code: 'tool_missing' });
    expect(reason.message).toContain('brew install yt-dlp');
  });

  it('gives up when yt-dlp takes too long', async () => {
    await service.close();
    service = await startService({ ytDlpPath: ytDlp.path, lookupTimeoutMs: 200 });
    await ytDlp.respond({ stdout: '{}', delayMs: 3000 });

    expect(await reasonOf(await lookUp('https://www.youtube.com/watch?v=x'))).toMatchObject({
      status: 504,
      code: 'timeout',
    });
  });
});

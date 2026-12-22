import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeMediaSite, type FakeMediaSite } from '../support/fakeMediaSite.ts';
import { fakeYouTubeApi } from '../support/fakeYouTubeApi.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let site: FakeMediaSite;
let service: RunningService;
let fileUrl: string;

test.beforeAll(async () => {
  // A 30-second clip made here; VP8 because the test browser has no H.264.
  const dir = await mkdtemp(path.join(tmpdir(), 'anymedia-clip-'));
  const clip = path.join(dir, 'clip.webm');
  await promisify(execFile)('ffmpeg', [
    ...['-f', 'lavfi', '-i', 'testsrc=duration=30:size=160x120:rate=10'],
    ...['-f', 'lavfi', '-i', 'sine=duration=30'],
    ...['-c:v', 'libvpx', '-c:a', 'libvorbis', clip],
  ]);
  site = await createFakeMediaSite();
  fileUrl = site.file('/clip.webm', await readFile(clip), 'video/webm');
  await rm(dir, { recursive: true, force: true });
  ytDlp = await createFakeYtDlp();
  service = await startService({
    ytDlpPath: ytDlp.path,
    staticDir: path.resolve('dist'),
    relayAllowsAddress: (address) => address === '127.0.0.1',
  });
});
test.afterAll(async () => {
  await service.close();
  await site.close();
  await ytDlp.remove();
});

function consoleErrorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function lookUp(page: Page, dump: object) {
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', duration: 30, ...dump }) });
  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://videos.test/watch');
  await page.getByRole('button', { name: '讀取影片' }).click();
}

/** Waits until the browser has read the clip's length through the relay. */
const loaded = (video: Locator) =>
  expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.round(element.duration)), { timeout: 10_000 }).toBe(30);

const clipFormats = () => [{ url: fileUrl, protocol: 'http', ext: 'webm' }];

test('a site without an embedded player: the relayed file plays, seeks and reports the time', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { extractor_key: 'XVideos', formats: clipFormats() });
  const video = page.getByLabel('影片預覽');
  await loaded(video);
  await expect(page.getByText('目前時間 0:00')).toBeVisible();

  await video.evaluate((element: HTMLVideoElement) => {
    element.muted = true;
    return element.play();
  });
  await expect(page.getByText(/目前時間 0:0[1-9]/)).toBeVisible();
  await video.evaluate((element: HTMLVideoElement) => element.pause());

  await video.evaluate((element: HTMLVideoElement) => (element.currentTime = 20));
  await expect(page.getByText('目前時間 0:20')).toBeVisible();
  await page.getByRole('button', { name: '前進 5 秒' }).click();
  await expect(page.getByText('目前時間 0:25')).toBeVisible();
  await expect(video).toHaveJSProperty('currentTime', 25);
  await page.getByRole('button', { name: '後退 5 秒' }).click();
  await expect(video).toHaveJSProperty('currentTime', 20);
  expect(errors).toEqual([]);
});

test('YouTube: the embedded player shows the video, seeks and reports the time', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fakeYouTubeApi }),
  );
  await lookUp(page, { extractor_key: 'Youtube', id: 'aqz-KE-bpKQ', formats: clipFormats() });
  await expect(page.getByTestId('youtube-player')).toHaveText('YouTube aqz-KE-bpKQ');
  await expect(page.getByLabel('影片預覽')).toHaveCount(0);

  await page.evaluate(() => ((window as any).fakeYouTube.time = 12.5));
  await expect(page.getByText('目前時間 0:12')).toBeVisible();
  await page.getByRole('button', { name: '前進 5 秒' }).click();
  await expect(page.getByText('目前時間 0:17')).toBeVisible();
  expect(await page.evaluate(() => (window as any).fakeYouTube.time)).toBe(17.5);
  expect(errors).toEqual([]);
});

test('YouTube refuses to embed the video: the preview falls back to the relayed file', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fakeYouTubeApi }),
  );
  await lookUp(page, { extractor_key: 'Youtube', id: 'aqz-KE-bpKQ', formats: clipFormats() });
  await expect(page.getByTestId('youtube-player')).toBeVisible();

  // 150: the owner does not allow embedded playback.
  await page.evaluate(() => (window as any).fakeYouTube.events.onError({ data: 150 }));

  await loaded(page.getByLabel('影片預覽'));
  await expect(page.getByTestId('youtube-player')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('nothing to play: the thumbnail stays and the person is told', async ({ page }) => {
  await lookUp(page, { formats: [{ url: `${site.url}/index.m3u8`, protocol: 'm3u8_native', ext: 'mp4' }] });

  await expect(page.getByText('這支影片無法在工具內預覽。')).toBeVisible();
  await expect(page.getByRole('button', { name: '前進 5 秒' })).toHaveCount(0);
});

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
    ...['-c:v', 'libvpx', '-c:a', 'libopus', clip],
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
  await page.getByLabel('影片網址').press('Enter');
}

/** Waits until the browser has read the clip's length through the relay. */
const loaded = (video: Locator) =>
  expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.round(element.duration)), { timeout: 10_000 }).toBe(30);

const clipFormats = () => [{ url: fileUrl, protocol: 'http', ext: 'webm' }];

const clock = (page: Page) => page.getByTestId('clock');

test('a site without an embedded player: the relayed file plays and seeks, and fills the timeline with pictures', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { extractor_key: 'XVideos', formats: clipFormats() });
  const video = page.getByLabel('影片預覽');
  await loaded(video);

  await page.getByRole('button', { name: '播放' }).click();
  await expect(clock(page)).toHaveText(/^0:0[1-9]/);
  await page.getByRole('button', { name: '暫停' }).click();
  await expect(video).toHaveJSProperty('paused', true);
  await page.getByRole('slider', { name: '時間軸', exact: true }).press('ArrowUp');
  await expect(video).toHaveJSProperty('currentTime', 0.001);

  await expect(page.locator('[style*="data:image/jpeg"]')).toHaveCount(12, { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('YouTube: the embedded player follows the timeline, and the timeline follows the player', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fakeYouTubeApi }),
  );
  await lookUp(page, { extractor_key: 'Youtube', id: 'aqz-KE-bpKQ', formats: clipFormats() });
  await expect(page.getByTestId('youtube-player')).toHaveText('YouTube aqz-KE-bpKQ');
  await expect(page.getByLabel('影片預覽')).toHaveCount(0);
  const youTube = (key: string) => page.evaluate((key) => (window as any).fakeYouTube[key], key);

  // Showing a place starts the real one, silently; it is stopped again.
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => youTube('time')).toBeCloseTo(29.95, 1);
  await expect.poll(() => youTube('state')).toBe(2);
  expect(await youTube('muted')).toBe(false);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => youTube('time')).toBeCloseTo(0, 1);

  // Clicked inside YouTube's frame.
  await page.evaluate(() => (window as any).fakeYouTube.enter(1));
  await expect(clock(page)).toHaveText(/^0:0[1-9]/);
  await page.keyboard.press('l');
  await expect.poll(() => youTube('rate')).toBe(2);
  await page.evaluate(() => (window as any).fakeYouTube.enter(2));
  await expect(page.getByText('快轉')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('YouTube: the very first play goes on', async ({ page }) => {
  await page.route('https://www.youtube.com/iframe_api', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fakeYouTubeApi }),
  );
  await lookUp(page, { extractor_key: 'Youtube', id: 'aqz-KE-bpKQ' });
  await expect(page.getByTestId('youtube-player')).toBeVisible();
  // Nothing plays before it is asked to.
  await page.waitForTimeout(300);
  await expect(clock(page)).toHaveText('0:00.00');
  await page.keyboard.press('Space');
  await expect(clock(page)).toHaveText(/^0:0[2-9]/);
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
  await expect(page.getByRole('button', { name: '播放' })).toHaveCount(0);
});

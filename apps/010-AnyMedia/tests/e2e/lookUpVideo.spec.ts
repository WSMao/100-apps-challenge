import path from 'node:path';
import { expect, test, type ConsoleMessage } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  service = await startService({ ytDlpPath: ytDlp.path, staticDir: path.resolve('dist') });
});
test.afterAll(async () => {
  await service.close();
  await ytDlp.remove();
});

const onePixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

test('paste an address, see the video; a refused one shows why', async ({ page }) => {
  const consoleErrors: string[] = [];
  const onConsole = (message: ConsoleMessage) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  };
  page.on('console', onConsole);
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  await page.route('https://thumbnails.test/**', (route) => route.fulfill({ contentType: 'image/png', body: onePixel }));
  await ytDlp.respond({
    stdout: JSON.stringify({
      title: 'Big Buck Bunny',
      thumbnail: 'https://thumbnails.test/bunny.png',
      duration: 3725,
      formats: [
        { vcodec: 'avc1', height: 1080 },
        { vcodec: 'avc1', height: 720 },
      ],
    }),
  });

  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.getByLabel('影片網址').press('Enter');

  await expect(page.getByRole('heading', { name: 'Big Buck Bunny' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Big Buck Bunny' })).toHaveJSProperty('naturalWidth', 1);
  await expect(page.getByText('全長 1:02:05')).toBeVisible();
  await expect(page.getByLabel('下載畫質').getByRole('option')).toHaveText(['最高畫質', '1080p', '720p']);
  await expect(page.getByText('可用畫質')).toHaveCount(0);
  expect(consoleErrors).toEqual([]);

  await ytDlp.respond({ stderr: 'ERROR: [youtube] x: This video is DRM protected', exitCode: 1 });
  await page.getByLabel('影片網址').fill('https://www.youtube.com/watch?v=locked');
  // Chromium logs any non-2xx response itself; only that expected line is tolerated from here on.
  await page.getByLabel('影片網址').press('Enter');

  await expect(page.getByRole('alert')).toHaveText('這支影片受 DRM 保護，無法下載。');
  await expect(page.getByRole('heading', { name: 'Big Buck Bunny' })).toBeHidden();
  expect(consoleErrors.filter((line) => !line.includes('status of 422'))).toEqual([]);
});

test('a post with several videos says that only the first is downloaded', async ({ page }) => {
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'Four of them', duration: 9, videos_in_post: 4, formats: [{ vcodec: 'avc1', height: 720 }] }) });
  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://www.threads.com/t/x');
  await page.getByLabel('影片網址').press('Enter');

  await expect(page.getByText('這篇貼文有 4 支影片，只會下載第一支。')).toBeVisible();
});

test('an address that cannot be read leaves the start page as it is, with the reason', async ({ page }) => {
  await ytDlp.respond({ stdout: '2026.12.12' });
  // Also when the version at the bottom is slow to come.
  let answer = () => {};
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/tools', async (route) => {
    await asked;
    await route.continue();
  });
  await page.goto(service.url);
  const field = page.getByLabel('影片網址');
  const place = await field.boundingBox();
  answer();
  await expect(page.getByLabel('外部工具')).toContainText('yt-dlp 版本');
  expect(await field.boundingBox()).toEqual(place);
  await ytDlp.respond({ stderr: 'ERROR: [youtube] x: This video is DRM protected', exitCode: 1 });
  await field.fill('https://www.youtube.com/watch?v=locked');
  await field.press('Enter');

  await expect(page.getByRole('alert')).toHaveText('這支影片受 DRM 保護，無法下載。');
  await expect(page.getByRole('heading', { name: 'Paste Edit Save' })).toBeVisible();
  expect(await field.boundingBox()).toEqual(place);
});

test('a pasted address is read at once, in place of the one before; other text is not', async ({ page }) => {
  const asked: string[] = [];
  let answerFirst = () => {};
  const firstHeld = new Promise<void>((resolve) => (answerFirst = resolve));
  await page.route('**/api/video-info', async (route) => {
    const { url } = route.request().postDataJSON() as { url: string };
    asked.push(url);
    const name = url.split('/').at(-1)!;
    if (name === 'first') await firstHeld;
    const video = { url, title: name, thumbnailUrl: null, durationSeconds: null, fps: null, qualities: [], preview: { youtubeId: null, relayPath: null, film: null } };
    await route.fulfill({ json: { video } });
  });
  const field = page.getByLabel('影片網址');
  // Dispatched rather than typed, so the clipboard of whoever runs the tests is left alone.
  const paste = (text: string) =>
    field.evaluate((element, pasted) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', pasted);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, text);
  await page.goto(service.url);

  await paste('just some words');
  await paste(' https://videos.test/first\n');
  await expect(field).toHaveValue('https://videos.test/first');
  await expect(page.getByRole('status')).toHaveText('讀取中…');

  await paste('https://videos.test/second');
  await expect(field).toHaveValue('https://videos.test/second');
  await expect(page.getByRole('heading', { name: 'second' })).toBeVisible();

  // The answer to the first comes last, and is no longer wanted.
  const late = page.waitForResponse('**/api/video-info');
  answerFirst();
  await (await late).finished();
  await expect(page.getByRole('heading', { name: 'second' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'first' })).toHaveCount(0);
  expect(asked).toEqual(['https://videos.test/first', 'https://videos.test/second']);
});

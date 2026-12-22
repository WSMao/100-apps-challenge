import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { makeClip, probe } from '../support/clips.ts';
import { createFakeMediaSite, type FakeMediaSite } from '../support/fakeMediaSite.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let site: FakeMediaSite;
let service: RunningService;
let workDir: string;
let source: string;
let previewUrl: string;

test.beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-clip-e2e-'));
  source = await makeClip(path.join(workDir, 'source.mp4'), { seconds: 30 });
  // VP8 for the preview, because the test browser has no H.264.
  const preview = await makeClip(path.join(workDir, 'preview.webm'), {
    seconds: 30,
    video: ['-c:v', 'libvpx'],
    audio: false,
  });
  site = await createFakeMediaSite();
  previewUrl = site.file('/preview.webm', await readFile(preview), 'video/webm');
  ytDlp = await createFakeYtDlp();
  service = await startService({
    ytDlpPath: ytDlp.path,
    outputDir: path.join(workDir, 'out'),
    staticDir: path.resolve('dist'),
    relayAllowsAddress: (address) => address === '127.0.0.1',
  });
});
test.afterAll(async () => {
  await service.close();
  await site.close();
  await ytDlp.remove();
  await rm(workDir, { recursive: true, force: true });
});

function consoleErrorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

// The queue lists every job since the service started, so each test has its own title.
async function lookUp(page: Page, title: string, formats: object[]) {
  await ytDlp.respond({
    stdout: JSON.stringify({ title, duration: 30, formats }),
    download: { copies: { [`${title}.mp4`]: source } },
  });
  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://videos.test/watch');
  await page.getByRole('button', { name: '讀取影片' }).click();
}

/** The path the page says it saved to. */
async function savedFile(page: Page, title: string): Promise<string> {
  const item = page.getByRole('region', { name: '下載佇列' }).getByRole('listitem').filter({ hasText: title });
  const saved = item.getByText('已儲存：');
  await expect(saved).toBeVisible({ timeout: 15_000 });
  return (await saved.innerText()).replace('已儲存：', '');
}

test('mark the start and end while watching, then download only that part', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Marked', [{ url: previewUrl, protocol: 'http', ext: 'webm' }]);
  const video = page.getByLabel('影片預覽');
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.round(element.duration))).toBe(30);
  const seek = async (seconds: number) => {
    await video.evaluate((element: HTMLVideoElement, to) => (element.currentTime = to), seconds);
  };

  await seek(12);
  await page.getByRole('button', { name: '設為起點' }).click();
  await expect(page.getByLabel('起點時間')).toHaveValue('0:12');
  await seek(8);
  await page.getByRole('button', { name: '設為終點' }).click();

  const button = page.getByRole('button', { name: '下載片段' });
  await expect(page.getByRole('alert')).toHaveText('終點必須晚於起點。');
  await expect(button).toBeDisabled();

  await seek(15.5);
  await page.getByRole('button', { name: '設為終點' }).click();
  await expect(page.getByLabel('終點時間')).toHaveValue('0:15.5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button.click();

  expect((await probe(await savedFile(page, 'Marked'))).duration).toBeCloseTo(3.5, 1);
  await expect(page.getByText('片段 0:12–0:15.5')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a video with no preview: type the times by hand', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Typed', []);
  await expect(page.getByText('這支影片無法在工具內預覽。')).toBeVisible();
  await expect(page.getByRole('button', { name: '設為起點' })).toHaveCount(0);

  await page.getByLabel('起點時間').fill('0:25');
  await page.getByLabel('終點時間').fill('0:40');
  await expect(page.getByRole('alert')).toHaveText('超出影片長度。');
  await expect(page.getByRole('button', { name: '下載片段' })).toBeDisabled();

  await page.getByLabel('終點時間').fill('0:27');
  await page.getByRole('button', { name: '下載片段' }).click();

  expect((await probe(await savedFile(page, 'Typed'))).duration).toBeCloseTo(2, 1);
  expect(errors).toEqual([]);
});

test('fast mode: chosen in place of the precise default, with its drift explained', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Quick', []);
  await page.getByLabel('起點時間').fill('0:05');
  await page.getByLabel('終點時間').fill('0:07');
  await expect(page.getByRole('radio', { name: '精準' })).toBeChecked();

  await page.getByRole('radio', { name: '快速' }).check();
  await expect(page.getByText('起訖點可能偏移數秒')).toBeVisible();
  await page.getByRole('button', { name: '下載片段' }).click();

  // The source's only keyframe before 0:05 is at 0, so the copy runs from there to 0:07.
  expect((await probe(await savedFile(page, 'Quick'))).duration).toBeCloseTo(7, 0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Quick' }).getByText('快速模式')).toBeVisible();
  expect(errors).toEqual([]);
});

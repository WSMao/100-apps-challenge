import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { downloadsButton, openDownloads } from '../support/downloadsMenu.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let outputDir: string;

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  outputDir = await mkdtemp(path.join(tmpdir(), 'anymedia-e2e-'));
  service = await startService({ ytDlpPath: ytDlp.path, outputDir, staticDir: path.resolve('dist') });
});
test.afterAll(async () => {
  await service.close();
  await ytDlp.remove();
  await rm(outputDir, { recursive: true, force: true });
});

const video = {
  title: 'Big Buck Bunny',
  formats: [
    { vcodec: 'avc1', height: 1080 },
    { vcodec: 'avc1', height: 720 },
  ],
};

test('pick a quality, watch the progress, get the file; a failed one shows why', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && consoleErrors.push(message.text()));
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  await ytDlp.respond({
    stdout: JSON.stringify(video),
    download: { progress: [['18', 400, 1000, 3_250_000]], files: { 'Big Buck Bunny.mp4': 'x' }, hold: true },
  });

  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
  await page.getByLabel('影片網址').press('Enter');

  const quality = page.getByLabel('下載畫質');
  await expect(quality.locator('option:checked')).toHaveText('1080p');
  await quality.selectOption({ label: '720p' });
  const button = page.getByRole('button', { name: '下載影片' });
  await button.click();

  // What the header shows without opening anything.
  await expect(downloadsButton(page)).toHaveAccessibleName('下載項目：1 個進行中，目前 40%');
  await expect(page.getByText('已加入下載')).toBeVisible();
  await openDownloads(page);
  await expect(page.getByRole('progressbar', { name: '下載進度' })).toHaveJSProperty('value', 40);
  await expect(page.getByText('下載中 40%・3.3 MB/s')).toBeVisible();
  // Another one can be queued while this one runs.
  await expect(button).toBeEnabled();

  await ytDlp.release();
  await expect(page.getByText(`已儲存：${path.join(outputDir, 'Big Buck Bunny.mp4')}`)).toBeVisible();
  expect(await readdir(outputDir)).toEqual(['Big Buck Bunny.mp4']);
  expect((await ytDlp.calls()).at(-1)).toContain('res:720,fps,vcodec:h264,acodec:aac');

  await ytDlp.respond({
    stdout: JSON.stringify(video),
    download: { stderr: 'ERROR: unable to write data\n', exitCode: 1 },
  });
  // The open list lies over the button.
  await page.keyboard.press('Escape');
  await button.click();

  await expect(downloadsButton(page)).toHaveAccessibleName('下載項目：1 個下載失敗');
  await openDownloads(page);
  await expect(page.getByRole('alert')).toContainText('下載失敗');
  await expect(page.getByText('已儲存')).toHaveCount(1);
  // Seen, so no longer pointed out.
  await page.keyboard.press('Escape');
  await expect(downloadsButton(page)).toHaveAccessibleName('下載項目');
  expect(consoleErrors).toEqual([]);
});

test('download before the video is read, in the default quality', async ({ page }) => {
  await ytDlp.respond({ stdout: JSON.stringify(video), delayMs: 3000, download: { files: { 'Early.mp4': 'x' } } });
  await page.goto(service.url);
  const settings = page.getByRole('banner').getByRole('button', { name: '設定' });
  const standard = page.getByRole('combobox', { name: '預設畫質' });
  await settings.click();
  await expect(standard.locator('option:checked')).toHaveText('1080p');
  await standard.selectOption({ label: '720p' });
  await page.keyboard.press('Escape');

  const button = page.getByRole('button', { name: '下載影片' });
  const place = await button.boundingBox();
  await page.getByLabel('影片網址').fill('https://videos.test/early');
  await page.getByLabel('影片網址').press('Enter');
  await expect(page.getByText('讀取中…')).toBeVisible();
  await expect(page.getByLabel('下載畫質')).toHaveCount(0);
  await expect(page.getByText('可立即點擊下載影片')).toBeVisible();
  // The page stays as it was: the button is where the hand already is.
  expect(await button.boundingBox()).toEqual(place);
  await button.click();

  await expect(page.getByText('已加入下載（720p）')).toBeVisible();
  expect(await button.boundingBox()).toEqual(place);
  // Straight to the downloads: ready for the next address, and no editor when the reading is done.
  await expect(page.getByLabel('影片網址')).toHaveValue('');
  await expect(page.getByLabel('影片網址')).toBeFocused();
  await expect(await openDownloads(page)).toContainText('Early.mp4', { timeout: 15_000 });
  expect((await ytDlp.calls()).filter((call) => call.includes('--format-sort')).at(-1)).toContain('res:720,fps,vcodec:h264,acodec:aac');

  await expect(page.getByRole('heading', { name: 'Paste Edit Save' })).toBeVisible();
  await expect(page.getByRole('slider', { name: '時間軸' })).toHaveCount(0);

  await ytDlp.respond({ stdout: JSON.stringify(video) });
  await page.keyboard.press('Escape');
  await page.getByLabel('影片網址').fill('https://videos.test/read');
  await page.getByLabel('影片網址').press('Enter');
  await expect(page.getByLabel('下載畫質').locator('option:checked')).toHaveText('720p');
  await settings.click();
  await standard.selectOption({ label: '最高畫質' });
  await expect(page.getByLabel('下載畫質').locator('option:checked')).toHaveText('最高畫質');
  await page.waitForLoadState('networkidle');
  await page.reload();
  await settings.click();
  await expect(standard.locator('option:checked')).toHaveText('最高畫質');
});

test('says when a video is being cut or converted instead of fetched', async ({ page }) => {
  let stage = 'cutting';
  const running = { id: 'a', url: 'https://videos.test/a', title: 'Clip', height: null, segments: [], output: 'merged', cutMode: 'precise', sound: true };
  await page.route('**/api/downloads', (route) =>
    route.fulfill({
      json: { downloads: [{ ...running, status: 'downloading', stage, progress: 73, bytesPerSecond: null, filePath: null, filePaths: [], error: null }] },
    }),
  );
  await page.goto(service.url);
  await openDownloads(page);

  await expect(page.getByText('剪輯中 73%')).toBeVisible();
  stage = 'converting';
  await expect(page.getByText('轉檔中 73%')).toBeVisible();
});

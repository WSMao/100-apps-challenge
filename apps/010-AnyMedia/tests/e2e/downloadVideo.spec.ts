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
  await page.getByRole('button', { name: '讀取影片' }).click();

  const quality = page.getByLabel('下載畫質');
  await expect(quality.locator('option:checked')).toHaveText('最高畫質');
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
  expect((await ytDlp.calls()).at(-1)).toContain('bv*[height<=720]+ba/b[height<=720]/b[height<=?720]');

  await ytDlp.respond({
    stdout: JSON.stringify(video),
    download: { stderr: 'ERROR: unable to write data\n', exitCode: 1 },
  });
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

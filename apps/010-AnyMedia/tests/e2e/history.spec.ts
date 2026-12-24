import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { downloadsButton, downloadsList } from '../support/downloadsMenu.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;

const start = () =>
  startService({
    ytDlpPath: ytDlp.path,
    outputDir: path.join(workDir, 'videos'),
    dataDir: path.join(workDir, 'data'),
    staticDir: path.resolve('dist'),
  });

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({
    stdout: JSON.stringify({ title: 'Big Buck Bunny', formats: [] }),
    download: { files: { 'Big Buck Bunny.mp4': 'x' } },
  });
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-e2e-history-'));
  service = await start();
});
test.afterAll(async () => {
  await service.close();
  await ytDlp.remove();
  await rm(workDir, { recursive: true, force: true });
});

test('choose the folder, download, and find both again after a restart', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && consoleErrors.push(message.text()));
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  const chosen = path.join(workDir, 'chosen');
  const url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
  const folder = page.getByLabel('輸出資料夾');
  const openSettings = page.getByRole('banner').getByRole('button', { name: '設定' });
  const openHistory = downloadsButton(page);
  const history = downloadsList(page);

  const lookUp = async () => {
    await page.getByLabel('影片網址').fill(url);
    await page.getByLabel('影片網址').press('Enter');
  };

  await page.goto(service.url);
  await openHistory.click();
  await expect(history).toContainText('還沒有下載項目');
  await page.keyboard.press('Escape');
  await expect(history).toBeHidden();

  await openSettings.click();
  await expect(folder).toHaveValue(path.join(workDir, 'videos'));
  await folder.fill(chosen);
  await page.getByRole('button', { name: '儲存資料夾' }).click();
  await expect(page.getByText('資料夾已更新')).toBeVisible();
  await lookUp();
  await expect(folder).toBeHidden();
  await page.getByRole('button', { name: '下載影片' }).click();
  // Even when opened before the file is saved: it shows up by itself.
  await openHistory.click();
  await expect(history).toContainText(path.join(chosen, 'Big Buck Bunny.mp4'));
  // Listed once, though both the queue and the history know it.
  await expect(history.getByRole('link', { name: 'Big Buck Bunny' })).toHaveCount(1);
  await expect(history.getByRole('listitem')).toHaveCount(1);

  await service.close();
  service = await start();
  await page.goto(service.url);

  await openHistory.click();
  await expect(history).toContainText('Big Buck Bunny');
  await expect(history).toContainText(path.join(chosen, 'Big Buck Bunny.mp4'));
  await expect(history.getByRole('link', { name: 'Big Buck Bunny' })).toHaveAttribute('href', url);
  expect(consoleErrors).toEqual([]);

  // Opening a file that is gone says so.
  await expect(history.getByRole('button', { name: '開啟檔案位置' })).toBeVisible();
  await rm(path.join(chosen, 'Big Buck Bunny.mp4'));
  await history.getByRole('button', { name: path.join(chosen, 'Big Buck Bunny.mp4') }).click();
  await expect(history.getByRole('alert')).toContainText('找不到這個檔案');
  // The address is behind the title, not written out as well.
  await expect(history).not.toContainText(url);
  await history.getByRole('button', { name: '移除紀錄' }).click();
  await expect(history).toContainText('還沒有下載項目');
  await openSettings.click();
  await expect(history).toBeHidden();
  await expect(folder).toHaveValue(chosen);
  await folder.fill('relative/folder');
  await page.getByRole('button', { name: '儲存資料夾' }).click();
  await expect(page.getByRole('alert')).toContainText('無法使用這個資料夾');
});

import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { downloadsButton, downloadsList, openDownloads } from '../support/downloadsMenu.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let outputDir: string;

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  outputDir = await mkdtemp(path.join(tmpdir(), 'anymedia-e2e-queue-'));
  service = await startService({ ytDlpPath: ytDlp.path, outputDir, staticDir: path.resolve('dist') });
});
test.afterAll(async () => {
  await service.close();
  await ytDlp.remove();
  await rm(outputDir, { recursive: true, force: true });
});

test('queue two videos, keep watching them across lookups, cancel one, retry a failed one', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && consoleErrors.push(message.text()));
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  const site = (title: string, download: object) =>
    ytDlp.respond({ stdout: JSON.stringify({ title, formats: [] }), download });
  const lookUp = async (name: string) => {
    await page.getByLabel('影片網址').fill(`https://videos.test/${name}`);
    await page.getByLabel('影片網址').press('Enter');
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  };
  const queue = downloadsList(page);
  const first = queue.getByRole('listitem').filter({ hasText: 'First' });
  const second = queue.getByRole('listitem').filter({ hasText: 'Second' });
  const download = page.getByRole('button', { name: '下載影片' });

  await site('First', { progress: [['18', 400, 1000]], files: { 'First.mp4': 'x' }, hold: true });
  await page.goto(service.url);
  await lookUp('First');
  await download.click();
  await openDownloads(page);
  await expect(first.getByRole('progressbar', { name: '下載進度' })).toHaveJSProperty('value', 40);

  await site('Second', { progress: [['18', 400, 1000]], files: { 'Second.mp4': 'x' }, hold: true });
  await lookUp('Second');
  await download.click();
  await openDownloads(page);
  await expect(downloadsButton(page)).toHaveAccessibleName('下載項目：2 個進行中，目前 40%');
  await expect(second).toContainText('等待中');
  // Each has a bar of its own, the running one on top.
  await expect(second.getByRole('progressbar')).toHaveJSProperty('value', 0);
  await expect(queue.getByRole('listitem').first()).toContainText('First');
  await expect(first).toContainText('下載中 40%');

  await first.getByRole('button', { name: '取消' }).click();
  await expect(first).toContainText('已取消');
  await expect(first.getByRole('button')).toHaveText(['移除紀錄']);
  await expect(queue.getByRole('listitem').filter({ hasText: 'Second' })).toContainText('下載中 40%');
  await ytDlp.release();
  await expect(queue.getByText(`已儲存：${path.join(outputDir, 'Second.mp4')}`)).toBeVisible();
  expect(await readdir(outputDir)).toEqual(['Second.mp4']);

  await site('Third', { stderr: 'ERROR: unable to write data\n', exitCode: 1 });
  await lookUp('Third');
  await download.click();
  await openDownloads(page);
  const third = queue.getByRole('listitem').filter({ hasText: 'Third' });
  await expect(third.getByRole('alert')).toContainText('下載失敗');

  await site('Third', { files: { 'Third.mp4': 'x' } });
  await third.getByRole('button', { name: '重試' }).click();
  await expect(third).toContainText(`已儲存：${path.join(outputDir, 'Third.mp4')}`);
  await expect(third.getByRole('alert')).toHaveCount(0);

  // Finished ones: newest first.
  await expect(queue.getByRole('listitem').first()).toContainText('Third');

  await page.reload();
  await openDownloads(page);
  await expect(queue.getByRole('listitem')).toHaveCount(3);

  await first.getByRole('button', { name: '移除紀錄' }).click();
  await expect(first).toHaveCount(0);
  await queue.getByRole('button', { name: '清除全部' }).click();
  await queue.getByRole('button', { name: '不要' }).click();
  await expect(queue.getByRole('listitem')).toHaveCount(2);
  await queue.getByRole('button', { name: '清除全部' }).click();
  await expect(queue).toContainText('影片檔案會保留');
  await queue.getByRole('button', { name: '確定清除' }).click();
  await expect(queue).toContainText('還沒有下載項目');
  await expect(queue.getByRole('button')).toHaveCount(0);
  expect((await readdir(outputDir)).sort()).toEqual(['Second.mp4', 'Third.mp4']);
  expect(consoleErrors).toEqual([]);
});

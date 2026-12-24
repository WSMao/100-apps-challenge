import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { openDownloads } from '../support/downloadsMenu.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let outputDir: string;

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'Clip', formats: [] }), download: { files: { 'Clip.mp4': 'x' } } });
  outputDir = await mkdtemp(path.join(tmpdir(), 'anymedia-e2e-name-'));
  service = await startService({ ytDlpPath: ytDlp.path, outputDir, staticDir: path.resolve('dist') });
});
test.afterAll(async () => {
  await service.close();
  await ytDlp.remove();
  await rm(outputDir, { recursive: true, force: true });
});

test('name saved files with a prefix, a suffix and the date', async ({ page }) => {
  await page.goto(service.url);
  const open = page.getByRole('banner').getByRole('button', { name: '設定' });
  const panel = page.getByRole('region', { name: '設定' });
  await open.click();
  await expect(panel).toContainText('會存成 影片標題.mp4');

  await panel.getByLabel('檔名前綴').fill('a/b');
  await expect(panel.getByRole('alert')).toContainText('檔名前綴不能包含');
  await panel.getByLabel('檔名前綴').fill('旅行-');
  await panel.getByLabel('檔名後綴').fill('_備份');
  await panel.getByLabel('檔名標題').fill('家庭影片');
  await expect(panel).toContainText('會存成 旅行-家庭影片_備份.mp4');
  await panel.getByLabel('檔名標題').fill('');
  const date = panel.getByRole('button', { name: '檔名開頭加上下載日期' });
  const number = panel.getByRole('button', { name: '自動增量編號' });
  await expect(date).toHaveText('＋ 日期');
  await date.click();
  await expect(date).toHaveText(/^\d{4}-\d\d-\d\d×$/);
  await number.click();
  await number.click();
  await expect(number).toHaveAttribute('aria-pressed', 'false');
  await number.click();
  await expect(panel).toContainText(/會存成 \d{4}-\d\d-\d\d 旅行-影片標題_備份 1\.mp4/);
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await panel.getByLabel('檔名標題').fill('我的 Clip');
  await page.waitForLoadState('networkidle');

  await page.reload();
  await open.click();
  await expect(panel.getByLabel('檔名前綴')).toHaveValue('旅行-');
  await expect(panel.getByLabel('檔名標題')).toHaveValue('我的 Clip');
  for (const part of [date, number]) await expect(part).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('影片網址').fill('https://videos.test/clip');
  await page.getByLabel('影片網址').press('Enter');
  await page.getByRole('button', { name: '下載影片' }).click();
  await expect(await openDownloads(page)).toContainText(/\d{4}-\d\d-\d\d 旅行-我的 Clip_備份 1\.mp4/);
});

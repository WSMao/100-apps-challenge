import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { openDownloads } from '../support/downloadsMenu.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let service: RunningService;
let workDir: string;
let chosen: string;

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: JSON.stringify({ title: 'Placed', duration: 95 }), download: { files: { 'Placed.mp4': 'x' } } });
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-e2e-place-'));
  chosen = path.join(workDir, 'chosen');
  await mkdir(chosen);
  // Stands in for the Mac's window.
  const pickerPath = path.join(workDir, 'picker');
  await writeFile(pickerPath, `#!/bin/sh\necho '${chosen}/'\n`);
  await chmod(pickerPath, 0o755);
  service = await startService({ ytDlpPath: ytDlp.path, outputDir: path.join(workDir, 'videos'), pickerPath, staticDir: path.resolve('dist') });
});
test.afterAll(async () => {
  await service.close();
  await ytDlp.remove();
  await rm(workDir, { recursive: true, force: true });
});

test('the address starts in the middle; the save location is shown and picked with a click', async ({ page }) => {
  await page.goto(service.url);
  await expect(page.getByRole('heading', { name: 'Paste Edit Save' })).toBeVisible();
  await expect(page.getByRole('banner').getByLabel('影片網址')).toHaveCount(0);
  await expect(page.getByLabel('影片網址')).toBeFocused();
  const place = page.getByRole('button', { name: '儲存位置' });
  await expect(place).toContainText(path.join(workDir, 'videos'));

  await page.getByLabel('影片網址').fill('https://videos.test/placed');
  await page.getByLabel('影片網址').press('Enter');
  await expect(page.getByRole('heading', { name: 'Placed' })).toBeVisible();
  await expect(page.getByRole('banner').getByLabel('影片網址')).toHaveValue('https://videos.test/placed');
  await place.click();
  await expect(place).toContainText(chosen);
  await page.getByRole('button', { name: '下載 1:35' }).click();
  await expect(await openDownloads(page)).toContainText(path.join(chosen, 'Placed.mp4'));

  await page.keyboard.press('Escape');
  await page.getByLabel('影片網址').fill('');
  await expect(page.getByRole('heading', { name: 'Paste Edit Save' })).toBeVisible();
  await expect(page.getByLabel('影片網址')).toBeFocused();
});

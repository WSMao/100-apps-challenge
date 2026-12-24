import path from 'node:path';
import { expect, test } from '@playwright/test';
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

test('choosing another title language reads the shown video again, and is remembered', async ({ page }) => {
  const settings = page.getByRole('banner').getByRole('button', { name: '設定' });
  const language = page.getByRole('banner').getByLabel('標題語言');
  await ytDlp.respond({ stdout: JSON.stringify({ title: '大雄兔' }) });
  await page.goto(service.url);
  await settings.click();
  await expect(language.locator('option:checked')).toHaveText('繁體中文');
  await page.getByLabel('影片網址').fill('https://videos.test/watch');
  await page.getByLabel('影片網址').press('Enter');
  await expect(page.getByRole('heading', { name: '大雄兔' })).toBeVisible();

  await ytDlp.respond({ stdout: JSON.stringify({ title: '大きなウサギ' }) });
  await settings.click();
  await language.selectOption({ label: '日本語' });

  await expect(page.getByRole('heading', { name: '大きなウサギ' })).toBeVisible();
  expect((await ytDlp.calls()).at(-1)).toContain('Accept-Language:ja,en;q=0.5');

  await page.reload();
  await settings.click();
  await expect(language.locator('option:checked')).toHaveText('日本語');
});

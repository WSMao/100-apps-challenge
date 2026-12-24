import path from 'node:path';
import { expect, test } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { supportedSites } from '../../src/supportedSites.ts';

let service: RunningService;

test.beforeAll(async () => {
  service = await startService({ staticDir: path.resolve('dist') });
});
test.afterAll(() => service.close());

test('the address field does not name particular sites', async ({ page }) => {
  await page.goto(service.url);
  await expect(page.getByLabel('影片網址')).toHaveAttribute('placeholder', '貼上影片網址');
});

test('a button opens and closes the list of tested sites', async ({ page }) => {
  await page.goto(service.url);
  const button = page.getByRole('banner').getByRole('button', { name: '支援網站' });
  const list = page.getByRole('region', { name: '支援網站' });
  await expect(list).toBeHidden();

  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(list.getByRole('listitem')).toHaveText(supportedSites.map((site) => site.name));
  await expect(list).toContainText('其他網站也可以貼上網址試試');

  await button.click();
  await expect(list).toBeHidden();

  await button.click();
  await page.getByRole('button', { name: /^下載項目/ }).click();
  await expect(list).toBeHidden();
});

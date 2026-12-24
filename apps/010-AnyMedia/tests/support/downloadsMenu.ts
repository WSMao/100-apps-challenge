import { expect, type Page } from '@playwright/test';

/** The header button that opens the downloads. Its name goes on to say how they are doing. */
export const downloadsButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: /^下載項目/ });

export const downloadsList = (page: Page) => page.getByRole('region', { name: '下載項目' });

export async function openDownloads(page: Page) {
  if (!(await downloadsList(page).isVisible())) await downloadsButton(page).click();
  await expect(downloadsList(page)).toBeVisible();
  return downloadsList(page);
}

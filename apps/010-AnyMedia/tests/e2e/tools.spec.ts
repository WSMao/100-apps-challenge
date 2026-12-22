import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startService, type ServiceOptions } from '../../server/service.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;

test.beforeAll(async () => {
  ytDlp = await createFakeYtDlp();
  await ytDlp.respond({ stdout: '2026.09.01\n' });
});
test.afterAll(() => ytDlp.remove());

/** Opens the app of a service with these tools, checks the tool panel, and that the console stayed clean. */
async function withApp(page: Page, options: ServiceOptions, check: () => Promise<void>) {
  const consoleErrors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && consoleErrors.push(message.text()));
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  const service = await startService({ staticDir: path.resolve('dist'), ...options });
  try {
    await page.goto(service.url);
    await check();
    expect(consoleErrors).toEqual([]);
  } finally {
    await service.close();
  }
}

const panel = (page: Page) => page.getByRole('region', { name: '外部工具' });

test('shows the yt-dlp version and how to update it', async ({ page }) => {
  await withApp(page, { ytDlpPath: ytDlp.path, ffmpegPath: ytDlp.path }, async () => {
    await expect(panel(page)).toContainText('yt-dlp 版本 2026.09.01');
    await expect(panel(page)).toContainText('brew upgrade yt-dlp');
    await expect(panel(page)).not.toContainText('brew install');
  });
});

test('says how to install the tools that are missing', async ({ page }) => {
  await withApp(page, { ytDlpPath: '/nonexistent/yt-dlp', ffmpegPath: '/nonexistent/ffmpeg' }, async () => {
    await expect(panel(page)).toContainText('找不到 yt-dlp');
    await expect(panel(page)).toContainText('brew install yt-dlp');
    await expect(panel(page)).toContainText('找不到 ffmpeg');
    await expect(panel(page)).toContainText('brew install ffmpeg');
    await expect(panel(page)).not.toContainText('brew upgrade');
  });
});

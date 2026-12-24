import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { makeClip, probe } from '../support/clips.ts';
import { createFakeMediaSite, type FakeMediaSite } from '../support/fakeMediaSite.ts';
import { downloadsList, openDownloads } from '../support/downloadsMenu.ts';
import { createFakeYtDlp, type FakeYtDlp } from '../support/fakeYtDlp.ts';

let ytDlp: FakeYtDlp;
let site: FakeMediaSite;
let service: RunningService;
let workDir: string;
let source: string;
let previewUrl: string;

test.beforeAll(async () => {
  workDir = await mkdtemp(path.join(tmpdir(), 'anymedia-clip-e2e-'));
  source = await makeClip(path.join(workDir, 'source.mp4'), { seconds: 30 });
  // VP8 for the preview, because the test browser has no H.264.
  const preview = await makeClip(path.join(workDir, 'preview.webm'), {
    seconds: 30,
    video: ['-c:v', 'libvpx'],
    audio: false,
  });
  site = await createFakeMediaSite();
  previewUrl = site.file('/preview.webm', await readFile(preview), 'video/webm');
  ytDlp = await createFakeYtDlp();
  service = await startService({
    ytDlpPath: ytDlp.path,
    outputDir: path.join(workDir, 'out'),
    staticDir: path.resolve('dist'),
    relayAllowsAddress: (address) => address === '127.0.0.1',
  });
});
test.afterAll(async () => {
  await service.close();
  await site.close();
  await ytDlp.remove();
  await rm(workDir, { recursive: true, force: true });
});

function consoleErrorsOf(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Opens and closes the clip controls. */
const clipSection = (page: Page) => page.getByRole('button', { name: /^剪輯片段/ });

// The queue lists every job since the service started, so each test has its own title.
async function lookUp(page: Page, title: string, formats: object[], duration: number | null = 30) {
  await ytDlp.respond({
    stdout: JSON.stringify({ title, ...(duration !== null && { duration }), formats }),
    download: { copies: { [`${title}.mp4`]: source } },
  });
  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://videos.test/watch');
  await page.getByLabel('影片網址').press('Enter');
  await clipSection(page).click();
}

/** The path the page says it saved to. */
async function savedFile(page: Page, title: string): Promise<string> {
  const item = (await openDownloads(page)).getByRole('listitem').filter({ hasText: title });
  const saved = item.getByText('已儲存：');
  await expect(saved).toBeVisible({ timeout: 15_000 });
  return (await saved.innerText()).replace('已儲存：', '');
}

test('mark the start and end while watching, then download only that part', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Marked', [{ url: previewUrl, protocol: 'http', ext: 'webm' }]);
  const video = page.getByLabel('影片預覽');
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.round(element.duration))).toBe(30);
  const seek = async (seconds: number) => {
    await video.evaluate((element: HTMLVideoElement, to) => (element.currentTime = to), seconds);
  };

  await seek(12);
  await page.getByRole('button', { name: '設為起點' }).click();
  await expect(page.getByLabel('起點時間')).toHaveValue('0:12');
  await seek(8);
  await page.getByRole('button', { name: '設為終點' }).click();

  const button = page.getByRole('button', { name: '下載片段' });
  await expect(page.getByRole('alert')).toHaveText('終點必須晚於起點。');
  await expect(button).toBeDisabled();

  await seek(15.5);
  await page.getByRole('button', { name: '設為終點' }).click();
  await expect(page.getByLabel('終點時間')).toHaveValue('0:15.5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button.click();

  expect((await probe(await savedFile(page, 'Marked'))).duration).toBeCloseTo(3.5, 1);
  await expect(page.getByText('片段 0:12–0:15.5')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a video with no preview: type the times by hand', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Typed', []);
  await expect(page.getByText('這支影片無法在工具內預覽。')).toBeVisible();
  await expect(page.getByRole('button', { name: '設為起點' })).toHaveCount(0);

  await page.getByLabel('起點時間').fill('0:25');
  await page.getByLabel('終點時間').fill('0:40');
  await expect(page.getByRole('alert')).toHaveText('超出影片長度。');
  await expect(page.getByRole('button', { name: '下載片段' })).toBeDisabled();

  await page.getByLabel('終點時間').fill('0:27');
  await page.getByRole('button', { name: '下載片段' }).click();

  expect((await probe(await savedFile(page, 'Typed'))).duration).toBeCloseTo(2, 1);
  await expect(page.getByRole('slider', { name: '時間軸' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

const row = (page: Page, number: number) => page.getByRole('group', { name: `片段 ${number}`, exact: true });

async function typeSegment(page: Page, number: number, start: string, end: string) {
  await row(page, number).getByLabel('起點時間').fill(start);
  await row(page, number).getByLabel('終點時間').fill(end);
}

test('add, edit, reorder and delete segments, then download them merged', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Merged', []);
  const add = page.getByRole('button', { name: '新增片段' });

  await typeSegment(page, 1, '0:01', '0:02');
  await add.click();
  await typeSegment(page, 2, '0:20', '0:19');
  await expect(page.getByRole('alert')).toHaveText('終點必須晚於起點。');
  await expect(page.getByRole('button', { name: '下載片段' })).toBeDisabled();
  await row(page, 2).getByLabel('終點時間').fill('0:23');
  await add.click();
  await typeSegment(page, 3, '0:10', '0:12');

  await row(page, 3).getByRole('button', { name: '上移' }).click();
  await expect(row(page, 2).getByLabel('起點時間')).toHaveValue('0:10');
  await row(page, 1).getByRole('button', { name: '下移' }).click();
  await expect(row(page, 1).getByLabel('起點時間')).toHaveValue('0:10');
  await row(page, 2).getByRole('button', { name: '刪除' }).click();
  await expect(row(page, 3)).toHaveCount(0);
  await expect(page.getByRole('radio', { name: '合併成一檔' })).toBeChecked();
  await page.getByRole('button', { name: '下載片段' }).click();

  // 0:10–0:12 then 0:20–0:23.
  expect((await probe(await savedFile(page, 'Merged'))).duration).toBeCloseTo(5, 1);
  await expect(downloadsList(page)).toContainText('片段 0:10–0:12片段 0:20–0:23');
  expect(errors).toEqual([]);
});

test('mark several segments while watching and save one file for each', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Separate', [{ url: previewUrl, protocol: 'http', ext: 'webm' }]);
  const video = page.getByLabel('影片預覽');
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.round(element.duration))).toBe(30);
  const mark = async (edge: '起點' | '終點', seconds: number) => {
    await video.evaluate((element: HTMLVideoElement, to) => (element.currentTime = to), seconds);
    await page.getByRole('button', { name: `設為${edge}` }).click();
  };

  await mark('起點', 12);
  await mark('終點', 14);
  await page.getByRole('button', { name: '新增片段' }).click();
  await mark('起點', 3);
  await mark('終點', 6);
  // Marking goes to the row last worked in.
  await row(page, 1).getByLabel('起點時間').click();
  await mark('起點', 13);
  await expect(row(page, 1).getByLabel('起點時間')).toHaveValue('0:13');
  await expect(row(page, 2).getByLabel('起點時間')).toHaveValue('0:03');

  await page.getByRole('radio', { name: '每段一檔' }).check();
  await page.getByRole('button', { name: '下載片段' }).click();

  const item = (await openDownloads(page)).getByRole('listitem').filter({ hasText: 'Separate' });
  await expect(item.getByText('已儲存：')).toHaveCount(2, { timeout: 15_000 });
  const [first, second] = (await item.getByText('已儲存：').allInnerTexts()).map((text) => text.replace('已儲存：', ''));
  expect((await probe(first!)).duration).toBeCloseTo(1, 1);
  expect((await probe(second!)).duration).toBeCloseTo(3, 1);
  await expect(item).toContainText('每段一檔');
  expect(errors).toEqual([]);
});

test('fast mode: chosen in place of the precise default, with its drift explained', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Quick', []);
  await page.getByLabel('起點時間').fill('0:05');
  await page.getByLabel('終點時間').fill('0:07');
  await expect(page.getByRole('radio', { name: '精準' })).toBeChecked();

  await page.getByRole('radio', { name: '快速' }).check();
  await expect(page.getByText('起訖點可能偏移數秒')).toBeVisible();
  await page.getByRole('button', { name: '下載片段' }).click();

  // The source's only keyframe before 0:05 is at 0, so the copy runs from there to 0:07.
  expect((await probe(await savedFile(page, 'Quick'))).duration).toBeCloseTo(7, 0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Quick' }).getByText('快速模式')).toBeVisible();
  expect(errors).toEqual([]);
});

/** Where something sits along the timeline, as fractions of its length. */
async function spanOn(timeline: Locator, part: Locator) {
  const track = (await timeline.boundingBox())!;
  const box = (await part.boundingBox())!;
  return { from: (box.x - track.x) / track.width, to: (box.x + box.width - track.x) / track.width };
}

test('the timeline shows every segment and the playhead, and clicking it seeks so a start and end can be set', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Timeline', [{ url: previewUrl, protocol: 'http', ext: 'webm' }]);
  const video = page.getByLabel('影片預覽');
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => Math.round(element.duration))).toBe(30);
  const timeline = page.getByRole('slider', { name: '時間軸' });
  const marks = page.getByRole('list', { name: '時間軸上的片段' }).getByRole('listitem');
  const clickAt = async (fraction: number) => {
    const { width, height } = (await timeline.boundingBox())!;
    await timeline.click({ position: { x: width * fraction, y: height / 2 } });
  };
  const currentTime = () => video.evaluate((element: HTMLVideoElement) => element.currentTime);

  await clickAt(0.2);
  await expect.poll(currentTime).toBeCloseTo(6, 0);
  await expect(timeline).toHaveAttribute('aria-valuenow', '6');
  expect((await spanOn(timeline, page.getByTestId('playhead'))).from).toBeCloseTo(0.2, 1);
  await page.getByRole('button', { name: '設為起點' }).click();
  await clickAt(0.4);
  await expect.poll(currentTime).toBeCloseTo(12, 0);
  await page.getByRole('button', { name: '設為終點' }).click();
  await expect(page.getByLabel('起點時間')).toHaveValue(/^0:0(5\.9|6)/);
  await expect(page.getByLabel('終點時間')).toHaveValue(/^0:1(1\.9|2)/);

  await page.getByRole('button', { name: '新增片段' }).click();
  await page.getByLabel('起點時間').nth(1).fill('0:21');
  await page.getByLabel('終點時間').nth(1).fill('0:27');

  await expect(marks).toHaveCount(2);
  const first = await spanOn(timeline, marks.nth(0));
  const second = await spanOn(timeline, marks.nth(1));
  expect([first.from, first.to]).toEqual([expect.closeTo(0.2, 1), expect.closeTo(0.4, 1)]);
  expect([second.from, second.to]).toEqual([expect.closeTo(0.7, 1), expect.closeTo(0.9, 1)]);
  await expect(marks.nth(1)).toHaveAccessibleName('片段 2：0:21–0:27');

  await timeline.press('ArrowRight');
  await expect.poll(currentTime).toBeCloseTo(13, 0);
  expect(errors).toEqual([]);
});

test('the timeline takes the length from the player when the site does not say it', async ({ page }) => {
  await lookUp(page, 'Unknown', [{ url: previewUrl, protocol: 'http', ext: 'webm' }], null);

  await expect(page.getByRole('slider', { name: '時間軸' })).toHaveAttribute('aria-valuemax', '30');
});

test('the clip controls can be folded away without losing or hiding what was set', async ({ page }) => {
  await lookUp(page, 'Folded', [{ url: previewUrl, protocol: 'http', ext: 'webm' }]);
  const start = page.getByLabel('起點時間');
  await expect(page.getByRole('slider', { name: '時間軸' })).toBeVisible();
  await typeSegment(page, 1, '0:01', '0:02');

  await clipSection(page).click();
  await expect(clipSection(page)).toHaveAttribute('aria-expanded', 'false');
  for (const hidden of [start, page.getByRole('slider', { name: '時間軸' }), page.getByRole('button', { name: '設為起點' }), page.getByRole('radio')]) {
    await expect(hidden).toHaveCount(0);
  }
  await expect(clipSection(page)).toContainText('已設定 1 段');
  await expect(page.getByRole('button', { name: '下載片段' })).toBeEnabled();

  await clipSection(page).click();
  await expect(start).toHaveValue('0:01');
  await page.getByLabel('終點時間').fill('0:00');
  await clipSection(page).click();
  await expect(clipSection(page)).toContainText('片段時間有誤');
  await expect(page.getByRole('button', { name: '下載片段' })).toBeDisabled();
});

test('the clip controls start folded and stay the way they were left', async ({ page }) => {
  await lookUp(page, 'Remembered', []);
  await expect(clipSection(page)).toHaveAttribute('aria-expanded', 'true');

  await page.getByLabel('影片網址').press('Enter');
  await expect(clipSection(page)).toHaveAttribute('aria-expanded', 'true');
  await clipSection(page).click();
  await page.getByLabel('影片網址').press('Enter');
  await expect(clipSection(page)).toHaveAttribute('aria-expanded', 'false');
});

test('take seconds off the start and the end', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, 'Trimmed', []);
  const [head, tail] = [page.getByLabel('去頭'), page.getByLabel('去尾')];

  await head.fill('20');
  await tail.fill('15');
  await expect(page.getByRole('alert')).toHaveText('去掉的秒數超過影片長度。');
  await expect(page.getByRole('button', { name: '下載片段' })).toBeDisabled();
  await tail.fill('7.5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('起點時間')).toHaveValue('0:20');
  await expect(page.getByLabel('終點時間')).toHaveValue('0:22.5');

  await page.getByRole('button', { name: '新增片段' }).click();
  await expect(head).toBeDisabled();
  await row(page, 2).getByRole('button', { name: '刪除' }).click();
  // Changing the times by hand starts the seconds afresh.
  await expect(head).toHaveValue('');

  await head.fill('26');
  await page.getByRole('button', { name: '下載片段' }).click();
  expect((await probe(await savedFile(page, 'Trimmed'))).duration).toBeCloseTo(4, 1);
  expect(errors).toEqual([]);
});

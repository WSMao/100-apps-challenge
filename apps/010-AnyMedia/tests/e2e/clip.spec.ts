import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startService, type RunningService } from '../../server/service.ts';
import { makeClip, probe } from '../support/clips.ts';
import { createFakeMediaSite, type FakeMediaSite } from '../support/fakeMediaSite.ts';
import { openDownloads } from '../support/downloadsMenu.ts';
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

interface Video {
  title: string;
  preview?: boolean;
  duration?: number | null;
}

// The queue lists every job since the service started, so each test has its own title.
async function lookUp(page: Page, { title, preview = true, duration = 30 }: Video) {
  const formats = preview ? [{ url: previewUrl, protocol: 'http', ext: 'webm' }] : [];
  await ytDlp.respond({
    stdout: JSON.stringify({ title, fps: 25, ...(duration !== null && { duration }), formats }),
    download: { copies: { [`${title}.mp4`]: source } },
  });
  await page.goto(service.url);
  await page.getByLabel('影片網址').fill('https://videos.test/watch');
  await page.getByLabel('影片網址').press('Enter');
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  if (preview) await expect.poll(() => player(page).evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(0);
}

const player = (page: Page) => page.getByLabel('影片預覽');
const timeline = (page: Page) => page.getByRole('slider', { name: '時間軸', exact: true });
const clips = (page: Page) => page.getByRole('list', { name: '保留的片段' }).getByRole('listitem');
const clock = (page: Page) => page.getByTestId('clock');
const expectClips = (page: Page, names: string[]) =>
  expect.poll(() => clips(page).evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')!.split('：')[1]))).toEqual(names);
/** Where the picture is in the video. */
const expectPicture = (page: Page, seconds: number) =>
  expect.poll(() => player(page).evaluate((video: HTMLVideoElement) => video.currentTime)).toBeCloseTo(seconds, 0);

/** A point on the clips, or on the ruler above them, by its second on a 30-second timeline. */
async function pointAt(page: Page, second: number, ruler = false) {
  const { x, y, width } = (await timeline(page).boundingBox())!;
  return [x + (width * second) / 30, y + (ruler ? 15 : 70)] as const;
}
const hoverAt = async (page: Page, second: number) => page.mouse.move(...(await pointAt(page, second)), { steps: 3 });
const clickAt = async (page: Page, second: number) => page.mouse.click(...(await pointAt(page, second, true)));
async function drag(page: Page, from: number, to: number) {
  await page.mouse.move(...(await pointAt(page, from)));
  await page.mouse.down();
  await page.mouse.move(...(await pointAt(page, to)), { steps: 8 });
  await page.mouse.up();
}

/** What the page says it saved. */
async function savedFiles(page: Page, title: string, count = 1): Promise<string[]> {
  const item = (await openDownloads(page)).getByRole('listitem').filter({ hasText: title });
  const saved = item.getByText('已儲存：');
  await expect(saved).toHaveCount(count, { timeout: 20_000 });
  return (await saved.allInnerTexts()).map((text) => text.replace('已儲存：', ''));
}
const lengthOf = async (file: string) => (await probe(file)).duration;

test('cut with the keys where the mouse is, and download what is left as one', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { title: 'Cut' });
  await expect(page.getByText('全長 0:30，保留 0:30')).toBeVisible();

  // No click first: pointing is enough, and the picture follows.
  await hoverAt(page, 5.1);
  await expect(page.getByTestId('hover-line')).toHaveText('0:05');
  await expectPicture(page, 5);
  await expect(clock(page)).toHaveText('0:00.00');
  await page.keyboard.press('q');
  await expectClips(page, ['0:05 到 0:30']);

  await hoverAt(page, 10);
  await page.keyboard.press('Control+b');
  await expect(clips(page)).toHaveCount(1);
  await page.keyboard.press('Meta+b');
  await expectClips(page, ['0:05 到 0:15', '0:15 到 0:30']);
  await hoverAt(page, 13);
  await page.keyboard.press('Meta+b');
  await hoverAt(page, 11);
  await page.keyboard.press('Delete');
  // What follows closes up.
  await expectClips(page, ['0:05 到 0:15', '0:18 到 0:30']);
  await hoverAt(page, 17);
  await page.keyboard.press('w');
  await expectClips(page, ['0:05 到 0:15', '0:18 到 0:25']);
  await expect(page.getByLabel('去頭（秒）')).toHaveValue(/^5(\.\d)?$/);
  await expect(page.getByLabel('去尾（秒）')).toHaveValue(/^(5|4\.9|5\.1)$/);

  await page.keyboard.press('Meta+z');
  await expectClips(page, ['0:05 到 0:15', '0:18 到 0:30']);
  await page.keyboard.press('Meta+Shift+z');
  await expectClips(page, ['0:05 到 0:15', '0:18 到 0:25']);

  await expect(page.getByRole('radio', { name: '接成一支影片' })).toBeChecked();
  await page.getByRole('button', { name: '下載 0:17' }).click();
  await expect(page.getByText('已加入下載')).toBeVisible();
  const [file] = await savedFiles(page, 'Cut');
  expect(await lengthOf(file!)).toBeCloseTo(17, 0);
  expect(errors).toEqual([]);
});

test('without hover preview, keys and buttons cut at the white line', async ({ page }) => {
  await lookUp(page, { title: 'Line' });
  const skim = page.getByRole('button', { name: '滑過預覽' });
  await expect(skim).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('s');
  await expect(skim).toHaveAttribute('aria-pressed', 'false');

  await clickAt(page, 12);
  await expectPicture(page, 12);
  await hoverAt(page, 20);
  await expect(page.getByTestId('hover-line')).toHaveCount(0);
  await page.keyboard.press('q');
  await expectClips(page, ['0:12 到 0:30']);
  await clickAt(page, 6);
  await page.getByRole('button', { name: '分割' }).click();
  await expectClips(page, ['0:12 到 0:18', '0:18 到 0:30']);
  await page.getByRole('button', { name: '刪除' }).click();
  await expectClips(page, ['0:12 到 0:18']);
  await page.getByRole('button', { name: '刪除' }).click();
  await expect(page.getByText('至少要留下一段。')).toBeVisible();
  await page.getByRole('button', { name: '復原' }).click();
  await expect(clips(page)).toHaveCount(2);
});

test('a clip is only marked once it is pointed at or clicked', async ({ page }) => {
  await lookUp(page, { title: 'Marked' });
  const marked = clips(page).and(page.locator('[aria-current=true]'));
  await expect(marked).toHaveCount(0);
  await hoverAt(page, 10);
  await expect(marked).toHaveCount(1);
  await page.keyboard.press('Meta+b');
  await page.mouse.move(0, 0);
  await expect(marked).toHaveCount(0);

  await page.mouse.click(...(await pointAt(page, 20)));
  await page.mouse.move(0, 0);
  await expect(marked).toHaveAccessibleName(/^第 2 段/);
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('w');
  await page.mouse.click(...(await pointAt(page, 28)));
  await page.mouse.move(0, 0);
  await expect(marked).toHaveCount(0);
});

test('dragging an end inwards takes that much off, as typing the seconds does', async ({ page }) => {
  await lookUp(page, { title: 'Ends' });
  await drag(page, 0.1, 4.1);
  await expectClips(page, ['0:04 到 0:30']);
  await expect(page.getByLabel('去頭（秒）')).toHaveValue('4');
  await drag(page, 25.9, 20.9);
  await expectClips(page, ['0:04 到 0:25']);
  await expect(page.getByLabel('去尾（秒）')).toHaveValue('5');
  // And back out again.
  await drag(page, 20.9, 23.9);
  await expect(page.getByLabel('去尾（秒）')).toHaveValue('2');
  await expect(page.getByRole('button', { name: '下載 0:24' })).toBeEnabled();
});

test('drag clips to swap them and their edges to make them longer; save each as a file without sound', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { title: 'Dragged' });
  await hoverAt(page, 10);
  await page.keyboard.press('Meta+b');
  await hoverAt(page, 14);
  await page.keyboard.press('q');
  await expectClips(page, ['0:00 到 0:10', '0:14 到 0:30']);

  await drag(page, 5, 24);
  await expectClips(page, ['0:14 到 0:30', '0:00 到 0:10']);
  // The end of the last clip: no further than where the other kept part begins.
  await drag(page, 25.9, 40);
  await expectClips(page, ['0:14 到 0:30', '0:00 到 0:14']);
  await page.keyboard.press('Meta+z');
  // The start of the first one, which says that it can be dragged.
  await expect(clips(page).first().getByTestId('left-edge')).toHaveCSS('cursor', 'ew-resize');
  await drag(page, 0.1, 2.1);
  await expectClips(page, ['0:16 到 0:30', '0:00 到 0:10']);
  await page.keyboard.press('Meta+z');
  await hoverAt(page, 20);
  await page.keyboard.press('Alt+ArrowLeft');
  await expectClips(page, ['0:00 到 0:10', '0:14 到 0:30']);

  await page.getByRole('radio', { name: '每段各存一支' }).check();
  await page.getByRole('checkbox', { name: '輸出聲音' }).uncheck();
  await page.getByRole('button', { name: '下載 0:26' }).click();
  const files = await savedFiles(page, 'Dragged', 2);
  expect(await Promise.all(files.map(lengthOf))).toEqual([expect.closeTo(10, 0), expect.closeTo(16, 0)]);
  expect((await probe(files[0]!)).streams.map(({ codec_type }) => codec_type)).toEqual(['video']);
  await expect(page.getByRole('listitem').filter({ hasText: 'Dragged' })).toContainText('無聲音');
  expect(errors).toEqual([]);
});

test('move by picture, by the distance that was set, and from cut to cut', async ({ page }) => {
  await lookUp(page, { title: 'Moved' });
  await clickAt(page, 10);
  const start = Number((await clock(page).innerText()).split(':')[1]);
  const expectMoved = (by: number) =>
    expect.poll(async () => Number((await clock(page).innerText()).split(':')[1]) - start).toBeCloseTo(by, 1);

  // 25 pictures a second.
  await page.keyboard.press('ArrowRight');
  await expectMoved(0.04);
  await page.keyboard.press('Shift+ArrowRight');
  await expectMoved(0.44);

  await page.getByRole('banner').getByRole('button', { name: '設定' }).click();
  await page.getByLabel('移動多少').fill('3');
  await page.getByLabel('單位').selectOption({ label: '秒' });
  // While typing there, the timeline's keys are left alone.
  await page.getByLabel('移動多少').press('ArrowRight');
  await page.keyboard.press('Escape');
  await expectMoved(0.44);
  await page.keyboard.press('Shift+ArrowLeft');
  await expectMoved(-2.56);

  await page.keyboard.press('Meta+b');
  await page.keyboard.press('ArrowDown');
  await expect(clock(page)).toHaveText('0:29.95');
  await page.keyboard.press('ArrowUp');
  await expectMoved(-2.56);
  await page.keyboard.press('ArrowUp');
  await expect(clock(page)).toHaveText('0:00.00');

  await page.waitForLoadState('networkidle');
  await page.reload();
  await page.getByRole('banner').getByRole('button', { name: '設定' }).click();
  await expect(page.getByLabel('移動多少')).toHaveValue('3');
  await expect(page.getByLabel('單位').locator('option:checked')).toHaveText('秒');
});

test('play what is left, faster, and backwards', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { title: 'Played' });
  await hoverAt(page, 2);
  await page.keyboard.press('Meta+b');
  await hoverAt(page, 20);
  await page.keyboard.press('q');
  await expectClips(page, ['0:00 到 0:02', '0:20 到 0:30']);
  await page.mouse.move(0, 0);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(clock(page)).toHaveText('0:00.00');

  await page.keyboard.press('Space');
  await expect(player(page)).toHaveJSProperty('paused', false);
  // Over the part that was cut away.
  await expect.poll(() => player(page).evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(20);
  await page.keyboard.press('l');
  await expect(page.getByText('快轉 2 倍')).toBeVisible();
  await expect(player(page)).toHaveJSProperty('playbackRate', 2);
  // To the end, where it stops by itself.
  await expect(player(page)).toHaveJSProperty('paused', true, { timeout: 15_000 });
  await expect(clock(page)).toHaveText('0:11.95');

  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(page.getByText('倒帶 2 倍')).toBeVisible();
  await expect.poll(async () => Number((await clock(page).innerText()).split(':')[1])).toBeLessThan(10.5);
  await page.keyboard.press('k');
  await expect(page.getByText('倒帶')).toHaveCount(0);
  const stopped = await clock(page).innerText();
  await page.waitForTimeout(200);
  expect(await clock(page).innerText()).toBe(stopped);
  expect(errors).toEqual([]);
});

test('while the mouse previews, playing starts there, forwards or backwards', async ({ page }) => {
  await lookUp(page, { title: 'From' });
  const seconds = async () => Number((await clock(page).innerText()).split(':')[1]);
  for (const key of ['Space', 'l']) {
    await hoverAt(page, 10);
    await page.keyboard.press(key);
    await expect.poll(seconds).toBeGreaterThan(10.2);
    expect(await seconds()).toBeLessThan(15);
    await page.keyboard.press('k');
    await clickAt(page, 1);
  }
  await hoverAt(page, 20);
  await page.keyboard.press('j');
  await expect.poll(seconds).toBeLessThan(19.8);
  expect(await seconds()).toBeGreaterThan(14);
  await page.keyboard.press('k');

  // Turned off, it starts at the white line.
  await page.keyboard.press('s');
  await clickAt(page, 5);
  await hoverAt(page, 20);
  await page.keyboard.press('Space');
  await expect.poll(seconds).toBeGreaterThan(5.2);
  expect(await seconds()).toBeLessThan(10);
});

test('zoom around the white line, and see every key at a glance', async ({ page }) => {
  await lookUp(page, { title: 'Zoomed' });
  const zoom = page.getByRole('slider', { name: '時間軸縮放' });
  await clickAt(page, 15);
  const before = (await timeline(page).boundingBox())!.width;
  await page.keyboard.press('Meta+=');
  await page.keyboard.press('Meta+=');
  await expect(zoom).toHaveValue('2');
  expect((await timeline(page).boundingBox())!.width).toBeCloseTo(before * 4, 0);
  const view = (await page.getByTestId('timeline-view').boundingBox())!;
  expect((await page.getByTestId('playhead').boundingBox())!.x).toBeCloseTo(view.x + view.width / 2, -1);
  await zoom.fill('0');
  expect((await timeline(page).boundingBox())!.width).toBeCloseTo(before, 0);

  const help = page.getByRole('dialog', { name: '快捷鍵' });
  await page.keyboard.press('?');
  await expect(help).toContainText('裁掉左邊');
  await page.keyboard.press('q');
  await expectClips(page, ['0:00 到 0:30']);
  await page.keyboard.press('Escape');
  await expect(help).toHaveCount(0);
  await page.getByRole('button', { name: '快捷鍵' }).click();
  await help.getByRole('button', { name: '關閉' }).click();
  await expect(help).toHaveCount(0);
});

/** Splits the 30 seconds into 0–5, 5–10, 10–20 and 20–30. */
async function splitInFour(page: Page) {
  for (const second of [5, 10, 20]) {
    await hoverAt(page, second);
    await page.keyboard.press('Meta+b');
  }
  await expectClips(page, ['0:00 到 0:05', '0:05 到 0:10', '0:10 到 0:20', '0:20 到 0:30']);
}
const marked = (page: Page) => clips(page).and(page.locator('[aria-current=true]'));
async function withCommand(page: Page, act: () => Promise<void>) {
  await page.keyboard.down('Meta');
  await act();
  await page.keyboard.up('Meta');
}

test('choose several clips with Command, delete them together, and move them together', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { title: 'Several' });
  await splitInFour(page);
  // A click chooses the first; Command adds to it, and takes out again.
  await page.mouse.click(...(await pointAt(page, 2.5)));
  await withCommand(page, async () => {
    for (const second of [7.5, 15, 7.5]) await page.mouse.click(...(await pointAt(page, second)));
  });
  await expect(marked(page)).toHaveCount(2);
  await expect(page.getByText('已選 2 段')).toBeVisible();
  // Pointing at another one does not change what is chosen.
  await hoverAt(page, 25);
  await expect(marked(page)).toHaveCount(2);
  await page.keyboard.press('Backspace');
  await expectClips(page, ['0:05 到 0:10', '0:20 到 0:30']);
  await page.keyboard.press('Meta+z');
  await expect(clips(page)).toHaveCount(4);
  await expect(marked(page)).toHaveCount(0);

  await withCommand(page, async () => {
    for (const second of [2.5, 7.5]) await page.mouse.click(...(await pointAt(page, second)));
  });
  await drag(page, 7.5, 29);
  await expectClips(page, ['0:10 到 0:20', '0:20 到 0:30', '0:00 到 0:05', '0:05 到 0:10']);
  await page.mouse.move(0, 0);
  await expect(marked(page)).toHaveCount(2);
  await page.keyboard.press('Alt+ArrowLeft');
  await expectClips(page, ['0:10 到 0:20', '0:00 到 0:05', '0:05 到 0:10', '0:20 到 0:30']);
  // A plain click is about that one only.
  await page.mouse.click(...(await pointAt(page, 12.5)));
  await page.mouse.move(0, 0);
  await expect(marked(page)).toHaveAccessibleName(/^第 2 段/);
  expect(errors).toEqual([]);
});

test('draw a box from the empty space to choose clips', async ({ page }) => {
  await lookUp(page, { title: 'Boxed' });
  await splitInFour(page);
  const box = page.getByTestId('box');
  const { y, height } = (await timeline(page).boundingBox())!;
  const [from] = await pointAt(page, 12);
  const [to] = await pointAt(page, 7);
  await page.mouse.move(from, y + height - 5);
  await page.mouse.down();
  await page.mouse.move(to, y + 60, { steps: 5 });
  await expect(box).toBeVisible();
  await expect(marked(page)).toHaveCount(2);
  await page.mouse.up();
  await expect(box).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(marked(page)).toHaveCount(2);

  // The page around it will do too: above, and below among the words.
  for (const start of [y - 8, y + height + 25]) {
    await page.mouse.click(from, y + height - 5);
    await expect(marked(page)).toHaveCount(0);
    await page.mouse.move((await pointAt(page, 22))[0], start);
    await page.mouse.down();
    await page.mouse.move(to, y + 60, { steps: 5 });
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await expect(marked(page)).toHaveCount(3);
  }
  expect(await page.evaluate(() => getSelection()!.toString())).toBe('');
  await page.mouse.click(from, y + height - 5);
  await withCommand(page, () => drag(page, 7, 13));
  await expect(marked(page)).toHaveCount(2);

  // With Command it can begin on a clip, and adds.
  await withCommand(page, () => drag(page, 28, 26));
  await expect(marked(page)).toHaveCount(3);
  // The order is still the same: nothing was dragged along.
  await expectClips(page, ['0:00 到 0:05', '0:05 到 0:10', '0:10 到 0:20', '0:20 到 0:30']);
  // A click in the empty space chooses nothing.
  await page.mouse.click(from, y + height - 5);
  await page.mouse.move(0, 0);
  await expect(marked(page)).toHaveCount(0);
});

test('the side wheel zooms around the mouse; with Shift it scrolls', async ({ page }) => {
  await lookUp(page, { title: 'Wheel' });
  const width = async () => (await timeline(page).boundingBox())!.width;
  const before = await width();
  await hoverAt(page, 9);
  const [mouse] = await pointAt(page, 9);
  for (let n = 0; n < 6; n++) await page.mouse.wheel(80, 0);
  await expect.poll(width).toBeCloseTo(before * 4, 0);
  expect((await pointAt(page, 9))[0]).toBeCloseTo(mouse, -1);

  const left = () => page.getByTestId('timeline-view').evaluate((view) => view.scrollLeft);
  const scrolled = await left();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(100, 0);
  await page.keyboard.up('Shift');
  await expect.poll(left).toBeGreaterThan(scrolled + 50);
  expect(await width()).toBeCloseTo(before * 4, 0);

  for (let n = 0; n < 8; n++) await page.mouse.wheel(-80, 0);
  await expect.poll(width).toBeCloseTo(before, 0);

  // A side wheel that was set to zoom pinches, which the browser tells as a wheel with Control.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -70);
  await page.keyboard.up('Control');
  await expect.poll(width).toBeCloseTo(before * 2, 0);
});

test('playing over a part that was cut away changes to a player that waits there already', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { title: 'Smooth' });
  // Kept: 0–2, 10–12 and 20–30.
  for (const [from, to] of [[12, 20], [2, 10]] as const) {
    await hoverAt(page, from);
    await page.keyboard.press('Meta+b');
    await hoverAt(page, to);
    await page.keyboard.press('q');
  }
  await expectClips(page, ['0:00 到 0:02', '0:10 到 0:12', '0:20 到 0:30']);
  await clickAt(page, 0);
  await expect(page.locator('video')).toHaveCount(2);
  // Notes how long the picture in front stands still, from one frame of the page to the next.
  await page.evaluate(() => {
    const seen = ((window as any).seen = { still: 0, wrong: 0, fronts: [] as number[] });
    let last = { time: -1, at: performance.now() };
    const look = () => {
      const video = document.querySelector<HTMLVideoElement>('video[aria-label]')!;
      const number = Array.from(document.querySelectorAll('video')).indexOf(video);
      if (seen.fronts.at(-1) !== number) seen.fronts.push(number);
      const now = performance.now();
      if (video.currentTime !== last.time) last = { time: video.currentTime, at: now };
      if (video.currentTime > 0.5) seen.still = Math.max(seen.still, now - last.at);
      if ((video.currentTime > 2.15 && video.currentTime < 9.9) || (video.currentTime > 12.15 && video.currentTime < 19.9)) seen.wrong++;
      if (video.currentTime < 21) requestAnimationFrame(look);
    };
    look();
  });
  await page.mouse.move(0, 0);
  await page.keyboard.press('Space');
  await expect.poll(() => player(page).evaluate((video: HTMLVideoElement) => video.currentTime), { timeout: 15_000 }).toBeGreaterThan(21);
  await page.keyboard.press('k');
  const seen = await page.evaluate(() => (window as any).seen);
  expect(seen.fronts).toEqual([0, 1, 0]);
  expect(seen.wrong).toBe(0);
  expect(seen.still).toBeLessThan(500);
  await expect(page.locator('video').nth(1)).toHaveJSProperty('paused', true);
  expect(errors).toEqual([]);
});

test('type the seconds to take off, also for a video with no preview', async ({ page }) => {
  const errors = consoleErrorsOf(page);
  await lookUp(page, { title: 'Trimmed', preview: false });
  await expect(page.getByText('這支影片無法在工具內預覽。')).toBeVisible();
  const [head, tail] = [page.getByLabel('去頭（秒）'), page.getByLabel('去尾（秒）')];
  const button = page.getByRole('button', { name: /^下載 \d/ });

  await head.fill('20');
  await tail.fill('15');
  await expect(page.getByRole('alert')).toHaveText('去掉的秒數超過影片長度。');
  await expect(button).toBeDisabled();
  await tail.fill('7.5');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectClips(page, ['0:20 到 0:23']);
  await button.click();
  const [file] = await savedFiles(page, 'Trimmed');
  expect(await lengthOf(file!)).toBeCloseTo(2.5, 1);
  await page.keyboard.press('Escape');

  // Each field is one step back, however many keys it took.
  await page.keyboard.press('Meta+z');
  await expect(tail).toHaveValue('0');
  await page.keyboard.press('Meta+z');
  await expect(head).toHaveValue('0');
  expect(errors).toEqual([]);
});

test('nobody knows the length: the times are typed by hand', async ({ page }) => {
  await lookUp(page, { title: 'Unknown', preview: false, duration: null });
  await expect(timeline(page)).toHaveCount(0);
  await expect(page.getByText('全長未知')).toBeVisible();

  await page.getByLabel('從').fill('0:25');
  await expect(page.getByRole('alert')).toHaveText('請輸入起點與終點。');
  await page.getByLabel('到', { exact: true }).fill('0:27');
  await page.getByRole('button', { name: '下載片段' }).click();
  const [file] = await savedFiles(page, 'Unknown');
  expect(await lengthOf(file!)).toBeCloseTo(2, 1);
});

test('the timeline takes the length from the player when the site does not say it', async ({ page }) => {
  await lookUp(page, { title: 'Asked', duration: null });

  await expectClips(page, ['0:00 到 0:30']);
});

test('fast cutting is a setting, with its drift explained', async ({ page }) => {
  await lookUp(page, { title: 'Quick', preview: false });
  await page.getByRole('banner').getByRole('button', { name: '設定' }).click();
  const mode = page.getByRole('combobox', { name: '裁切模式' });
  await expect(mode.locator('option:checked')).toHaveText('精準');
  await page.getByRole('button', { name: '裁切模式說明' }).hover();
  await expect(page.getByText('起訖點可能偏移數秒')).toBeVisible();
  await mode.selectOption({ label: '快速' });
  await page.keyboard.press('Escape');

  await page.getByLabel('去頭（秒）').fill('5');
  await page.getByLabel('去尾（秒）').fill('23');
  await page.getByRole('button', { name: '下載 0:02' }).click();
  // The source's only keyframe before 0:05 is at 0, so the copy runs from there to 0:07.
  const [file] = await savedFiles(page, 'Quick');
  expect(await lengthOf(file!)).toBeCloseTo(7, 0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Quick' }).getByText('快速模式')).toBeVisible();
});

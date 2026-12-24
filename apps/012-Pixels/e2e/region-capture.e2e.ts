/**
 * Shortcut -> overlay -> drag a region -> editor -> save, against the real Windows app
 * built with the `e2e` feature (synthetic 800x600 screen). See the README.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { Session, until } from './webdriver.ts';

/** `hotkey` types Ctrl+Shift+4 at the OS; `command` asks the app, bypassing the OS. */
const TRIGGER = process.env.PIXELS_E2E_TRIGGER ?? 'hotkey';

const target = process.env.CARGO_TARGET_DIR ?? resolve(import.meta.dirname, '../src-tauri/target');
const application = join(target, 'debug', 'pixels.exe');

/** The app's strings, in whichever language it turned out to be showing. */
let strings: Record<string, string>;

let driver: ChildProcess;
let session: Session;
let saved: string | undefined;

before(async () => {
  assert.ok(existsSync(application), `${application} is missing: run pnpm build:e2e`);
  driver = spawn(join(homedir(), '.cargo', 'bin', 'tauri-driver.exe'), { stdio: 'inherit' });
  session = await until('tauri-driver', () => Session.start(application), 60_000);
});

after(async () => {
  await session?.end();
  driver?.kill();
  if (saved) rmSync(saved, { force: true });
});

/** WebDriver only reaches the webview, so a global shortcut has to be typed at the OS. */
async function captureRegion() {
  if (TRIGGER === 'command') {
    await session.run("window.__TAURI_INTERNALS__.invoke('e2e_start_region_capture')");
    return;
  }
  execFileSync('powershell', [
    '-NoProfile',
    '-Command',
    "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^+4')",
  ]);
}

const canvasSize = (selector: string) =>
  session.run<[number, number] | null>(
    `const canvas = document.querySelector(arguments[0]);
     return canvas && [canvas.width, canvas.height];`,
    selector,
  );

test('a region selected after the shortcut reaches the editor and can be saved', async () => {
  // Both windows exist from startup; wait until their pages listen for events.
  await until('the editor', async () => {
    await session.switchTo('index.html');
    // Set once the settings are read and the language is settled.
    const language = await session.run<string>('return document.documentElement.lang');
    if (language !== 'zh-TW' && language !== 'en') return false;
    const table = resolve(import.meta.dirname, `../src/i18n/${language}.json`);
    strings = JSON.parse(readFileSync(table, 'utf8'));
    return session.run<boolean>(
      'return document.body.textContent.includes(arguments[0])',
      strings['editor.noCapture'],
    );
  });
  await session.switchTo('overlay.html');
  await until('the overlay', () =>
    session.run<boolean>("return document.querySelector('.overlay') !== null"),
  );

  // The editor page registers the shortcuts after loading, so press until one lands.
  // A press while the overlay is up does nothing.
  await until('the frozen frame', async () => {
    if ((await canvasSize('.overlay canvas'))?.[0] === 800) return true;
    await captureRegion();
    return false;
  });

  const [viewWidth, viewHeight] = await session.run<[number, number]>(
    'return [window.innerWidth, window.innerHeight]',
  );
  const from = { x: 100, y: 80 };
  const to = { x: 400, y: 280 };
  await session.drag(from, to);

  await session.switchTo('index.html');
  const [width, height] = await until('the captured image', () =>
    canvasSize(`canvas[aria-label="${strings['editor.canvas']}"]`),
  );
  assert.deepEqual(
    await session.run<string[]>(
      `return Array.from(document.querySelectorAll('[role="tab"][aria-selected="true"]'),
         (tab) => tab.textContent);`,
    ),
    [strings['tabs.title']!.replace('{number}', '1')],
  );
  // One image pixel of play for the rounding between viewport and image pixels.
  const near = (actual: number, expected: number) =>
    assert.ok(Math.abs(actual - expected) <= 1, `${actual} is not ${expected}`);
  near(width, ((to.x - from.x) * 800) / viewWidth);
  near(height, ((to.y - from.y) * 600) / viewHeight);

  // The synthetic screen encodes each pixel's position: red is x, green is y.
  const [red, green, blue] = await session.run<number[]>(
    `const canvas = document.querySelector(arguments[0]);
     return Array.from(canvas.getContext('2d').getImageData(0, 0, 1, 1).data);`,
    `canvas[aria-label="${strings['editor.canvas']}"]`,
  );
  near(red!, (from.x * 800) / viewWidth);
  near(green!, (from.y * 600) / viewHeight);
  near(blue!, 128);

  // The e2e build saves where Save As suggests, without the system dialog.
  await session.click(`//button[normalize-space()="${strings['output.saveAs']}"]`);
  const status = await until('the saved message', () =>
    session.run<string | null>(
      `return document.querySelector('[role="status"]')?.textContent ?? null`,
    ),
  );
  const [prefix] = strings['output.savedTo']!.split('{path}');
  assert.ok(status.startsWith(prefix!), status);
  saved = status.slice(prefix!.length);

  const png = readFileSync(saved);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
});

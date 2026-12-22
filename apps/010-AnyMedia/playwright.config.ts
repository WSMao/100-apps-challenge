import { existsSync } from 'node:fs';
import { defineConfig, chromium } from '@playwright/test';

// Use the system's Chromium when the browser this Playwright version wants is not downloaded.
const preinstalled = '/opt/pw-browsers/chromium';

export default defineConfig({
  testDir: 'tests/e2e',
  use: {
    launchOptions: !existsSync(chromium.executablePath()) && existsSync(preinstalled) ? { executablePath: preinstalled } : {},
  },
});

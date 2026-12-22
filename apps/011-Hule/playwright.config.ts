import { defineConfig, devices } from '@playwright/test'

const port = Number(process.env.HULE_WEB_PORT ?? 5111)

export default defineConfig({
  testDir: 'e2e',
  use: { baseURL: `http://localhost:${port}`, screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    {
      name: 'phone-landscape',
      use: { ...devices['Desktop Chrome'], viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
    },
  ],
  webServer: [
    {
      command: 'pnpm referee',
      port: Number(process.env.PORT ?? 8787),
      // 所有測試瀏覽器都來自本機同一個位址。
      env: { HULE_SERVER_DELAY: '50', HULE_ROOMS_PER_IP: '200', HULE_CONNECTIONS_PER_IP: '200' },
      reuseExistingServer: false,
    },
    { command: 'pnpm dev', url: `http://localhost:${port}`, reuseExistingServer: false },
  ],
})

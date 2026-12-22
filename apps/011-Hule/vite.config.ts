import { defineConfig } from 'vitest/config'

const port = Number(process.env.HULE_WEB_PORT ?? 5111)
// 遠端對戰的連線走同一個網址的 /ws，轉給本機的裁判伺服器。
const proxy = { '/ws': { target: `ws://127.0.0.1:${process.env.PORT ?? 8787}`, ws: true } }

export default defineConfig({
  server: { port, strictPort: true, proxy },
  preview: { port, strictPort: true, proxy },
  test: { include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'] },
})

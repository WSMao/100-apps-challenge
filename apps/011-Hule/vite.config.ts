import { defineConfig } from 'vitest/config'

const port = Number(process.env.HULE_WEB_PORT ?? 5111)

export default defineConfig({
  server: { port, strictPort: true },
  preview: { port, strictPort: true },
  test: { include: ['src/**/*.test.{ts,tsx}'] },
})

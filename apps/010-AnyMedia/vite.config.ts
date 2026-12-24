import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localServicePlugin } from './server/vitePlugin.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), localServicePlugin()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: {
    environment: 'node',
    // The service tests start real processes, which take long on a busy computer.
    testTimeout: 60_000,
    hookTimeout: 30_000,
    include: ['tests/unit/**/*.test.ts', 'tests/service/**/*.test.ts'],
  },
});

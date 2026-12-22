import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { localServicePlugin } from './server/vitePlugin.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), localServicePlugin()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/service/**/*.test.ts'],
  },
});

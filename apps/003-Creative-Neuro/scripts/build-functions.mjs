// #340: Vercel runs `api/*.ts` with plain Node ESM, which cannot follow the app's extensionless imports, `import.meta.env`
// or JSON imports (Vite handles those). So Vercel's build command (vercel.json: `pnpm build && pnpm build:functions`) bundles each function into one ES module in server/dist/ with Vite's
// SSR build: the project's own files are inlined, npm packages stay as imports (Vercel traces them from node_modules,
// including the native resvg binary), and `api/*.ts` only re-export the bundle.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  build: {
    ssr: true,
    outDir: 'server/dist',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: {
      input: {
        mcp: 'server/entries/mcp.ts',
        'oauth-protected-resource': 'server/entries/oauth-protected-resource.ts',
        ai: 'server/entries/ai.ts',
        'account-delete': 'server/entries/account-delete.ts',
      },
      output: { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' },
    },
  },
});

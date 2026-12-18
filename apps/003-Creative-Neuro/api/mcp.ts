// Vercel serverless function: /mcp (rewritten from vercel.json). Logic: server/mcpFunction.ts. Vercel runs api/ with plain
// Node, so this re-exports the bundle that `pnpm build:functions` makes (Vercel build command) (scripts/build-functions.mjs, #340).
export { default } from '../server/dist/mcp.mjs';

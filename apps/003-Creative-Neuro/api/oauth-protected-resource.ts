// Vercel serverless function: /.well-known/oauth-protected-resource[/mcp] (rewritten from vercel.json). Logic: server/mcpFunction.ts.
// Re-exports the bundle that `pnpm build:functions` makes (Vercel build command) (scripts/build-functions.mjs, #340).
export { default } from '../server/dist/oauth-protected-resource.mjs';

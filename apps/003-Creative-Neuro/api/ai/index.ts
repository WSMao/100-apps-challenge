// Vercel serverless function: POST /api/ai. Logic: server/aiFunction.ts. Re-exports the bundle that `pnpm build:functions` makes (Vercel build command)
// (scripts/build-functions.mjs, #340).
export { default } from '../../server/dist/ai.mjs';

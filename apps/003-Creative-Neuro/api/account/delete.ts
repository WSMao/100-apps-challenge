// Vercel serverless function: POST /api/account/delete. Logic: server/deleteAccount.ts and server/supabaseAccountBackend.ts
// (the only place that uses the Supabase secret key). Re-exports the bundle that `pnpm build:functions` makes (Vercel build command) (scripts/build-functions.mjs, #340).
export { default } from '../../server/dist/account-delete.mjs';

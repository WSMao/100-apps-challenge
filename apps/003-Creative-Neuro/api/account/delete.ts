// Vercel serverless function: POST /api/account/delete. All logic lives in server/deleteAccount.ts and
// server/supabaseAccountBackend.ts (the only place that uses the Supabase secret key).
import { createDeleteAccountFunctionModule } from '../../server/supabaseAccountBackend';

export default createDeleteAccountFunctionModule();

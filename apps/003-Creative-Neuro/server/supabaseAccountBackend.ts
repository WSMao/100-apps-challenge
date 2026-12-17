/**
 * Delete account (#326): the Supabase side. THIS IS THE ONLY MODULE ALLOWED TO USE THE SUPABASE SECRET KEY
 * (`SUPABASE_SECRET_KEY`, `sb_secret_...`); the guard test in tests/cloudSupabaseRows.test.ts fails if any
 * other file under src/ or server/ mentions it, and the README lists this use. The key comes from the
 * server environment only (never a `VITE_` variable, so it can never reach the browser bundle).
 *
 * Who is deleted is decided by `handleDeleteAccount` from the caller's verified token; this module only
 * carries out "delete user X" and always filters by that id.
 */
import { createClient } from '@supabase/supabase-js';
import { handleDeleteAccount, type AccountBackend } from './deleteAccount';
import { createSupabaseUserResolver } from './aiProxyAuth';

const PROJECTS_TABLE = 'projects';
/** The MCP request-limit log (#332): also removed with the login by `on delete cascade`, deleted here too so nothing waits on that. */
const MCP_REQUESTS_TABLE = 'mcp_requests';
/** The versions kept for undo (#336): removed with the project (foreign key) and with the login; deleted here too. */
const MCP_UNDO_TABLE = 'mcp_undo_snapshots';
const ASSETS_BUCKET = 'project-assets';
const PAGE = 1000;

type Result = { error: { message: string } | null };
interface StorageEntry {
  name: string;
  /** Null for a folder. */
  id: string | null;
}

/** The slice of the Supabase client used here (structural, so tests can fake it). */
export interface SecretClient {
  from(table: string): { delete(): { eq(column: string, value: string): PromiseLike<Result> } };
  storage: {
    from(bucket: string): {
      list(path: string, options?: { limit?: number; offset?: number }): PromiseLike<{ data: StorageEntry[] | null; error: { message: string } | null }>;
      remove(paths: string[]): PromiseLike<Result>;
    };
  };
  auth: { admin: { deleteUser(id: string): PromiseLike<Result> } };
}

function check({ error }: Result): void {
  if (error) throw new Error(error.message);
}

export function createSupabaseAccountBackend(client: SecretClient): AccountBackend {
  const bucket = () => client.storage.from(ASSETS_BUCKET);
  /** Every file path under a folder, folders followed down (`<owner>/<project>/<asset>`). */
  const filesUnder = async (folder: string): Promise<string[]> => {
    const found: string[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await bucket().list(folder, { limit: PAGE, offset });
      if (error) throw new Error(error.message);
      for (const entry of data ?? []) {
        if (entry.id === null) found.push(...(await filesUnder(`${folder}/${entry.name}`)));
        else found.push(`${folder}/${entry.name}`);
      }
      if ((data?.length ?? 0) < PAGE) return found;
    }
  };
  return {
    async deleteUserData(userId) {
      check(await client.from(PROJECTS_TABLE).delete().eq('owner_id', userId));
      check(await client.from(MCP_UNDO_TABLE).delete().eq('user_id', userId));
      check(await client.from(MCP_REQUESTS_TABLE).delete().eq('user_id', userId));
      const paths = await filesUnder(userId);
      for (let i = 0; i < paths.length; i += PAGE) check(await bucket().remove(paths.slice(i, i + PAGE)));
    },
    async deleteAuthUser(userId) {
      check(await client.auth.admin.deleteUser(userId));
    },
  };
}

export interface DeleteAccountEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
}

const defaultCreateClient = (url: string, key: string): SecretClient =>
  createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) as unknown as SecretClient;

/**
 * The deployed function. The caller is verified with the publishable key like the AI proxy does; the fake
 * sign-in token is never accepted. Without the secret key: 503; without the Supabase url: everything is refused.
 */
export function createDeleteAccountFunction(
  env: DeleteAccountEnv,
  doFetch: typeof fetch,
  createSecretClient: (url: string, key: string) => SecretClient = defaultCreateClient,
): (request: Request) => Promise<Response> {
  const url = env.VITE_SUPABASE_URL?.trim();
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  const resolveUser = url && publishableKey ? createSupabaseUserResolver({ url, publishableKey, fetch: doFetch }) : undefined;
  const backend = url && secretKey ? createSupabaseAccountBackend(createSecretClient(url, secretKey)) : undefined;
  return (request) => handleDeleteAccount(request, { resolveUser, backend });
}

/** The module Vercel runs: the environment is read per request, never at import time. */
export function createDeleteAccountFunctionModule(): { fetch(request: Request): Promise<Response> } {
  return { fetch: (request) => createDeleteAccountFunction(process.env, fetch)(request) };
}

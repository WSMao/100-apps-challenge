/**
 * Delete account (#326), platform-independent core: a web `Request` -> `Response` handler shared by the
 * Vite dev plugin and the Vercel function (same pattern as the AI proxy).
 *
 * Deleting an account needs power beyond the user's own (removing the login itself), so it runs here with
 * the Supabase secret key (see `supabaseAccountBackend.ts`, the ONLY module that may touch that key). The
 * safety rule: the user to delete is never taken from the request. It is whoever the bearer token belongs to,
 * as answered by Supabase (`resolveUser`); ids in the URL or body are ignored.
 *
 * Order: the user's cloud projects and files first, the login last. If the data cannot be deleted the login
 * stays, so the user can sign in and try again instead of leaving orphaned data nobody can reach.
 */

import { isMcpClientToken } from './tokenClaims';

/** Who the token belongs to (user id), or null when it is invalid or expired; rejects when it cannot tell. */
export type UserResolver = (token: string) => Promise<string | null>;

/** The powerful part, behind a seam: tests use a fake, production uses Supabase with the secret key. */
export interface AccountBackend {
  /** Deletes every cloud project row and every Storage file of this user, and nobody else's. */
  deleteUserData(userId: string): Promise<void>;
  /** Deletes the login (auth user). */
  deleteAuthUser(userId: string): Promise<void>;
}

export interface DeleteAccountDeps {
  /** Missing: every request is refused (401). */
  resolveUser: UserResolver | undefined;
  /** Missing (secret key not configured): 503. */
  backend: AccountBackend | undefined;
}

export const DELETE_ACCOUNT_ENDPOINT = '/api/account/delete';

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=UTF-8', 'cache-control': 'no-store', ...extra } });
const fail = (status: number, code: string, message: string) => json(status, { error: { code, message } });

export async function handleDeleteAccount(request: Request, deps: DeleteAccountDeps): Promise<Response> {
  if (request.method !== 'POST') return fail(405, 'method-not-allowed', 'Use POST.');
  const header = request.headers.get('authorization') ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  if (!token || !deps.resolveUser) return fail(401, 'unauthorized', 'Sign in to delete your account.');
  // A token issued to an MCP client (an outside AI app) is never enough to delete the account: only the web app's own sign-in is.
  if (isMcpClientToken(token)) return fail(403, 'forbidden', 'This sign-in cannot delete the account. Sign in to Neuro itself.');
  let userId: string | null;
  try {
    userId = await deps.resolveUser(token);
  } catch {
    return fail(502, 'upstream-unreachable', 'Could not verify who you are. Try again.');
  }
  if (!userId) return fail(401, 'unauthorized', 'Sign in to delete your account.');
  if (!deps.backend) return fail(503, 'not-configured', 'Account deletion is not configured on this server.');
  try {
    await deps.backend.deleteUserData(userId);
    await deps.backend.deleteAuthUser(userId);
  } catch {
    return fail(500, 'delete-failed', 'Could not delete the account. Nothing more was changed; try again.');
  }
  return json(200, { deleted: true });
}

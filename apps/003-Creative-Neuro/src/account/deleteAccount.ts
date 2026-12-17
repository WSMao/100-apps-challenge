/**
 * Deleting my account (#326, ADR-0011 point 5). With Supabase the server function `POST /api/account/delete`
 * does the work (it alone holds the secret key and decides who is deleted from the bearer token). Without
 * Supabase (`pnpm dev`, E2E) the fake cloud of this browser is cleared instead. Afterwards this account's
 * cloud cache on this device is removed and the user is signed out. Local projects are never touched.
 */
import type { AuthService } from '../auth/types.ts';
import type { CreativeNeuroDB } from '../db/index.ts';

export const DELETE_ACCOUNT_ENDPOINT = '/api/account/delete';

export type DeleteAccountErrorCode = 'not-signed-in' | 'unauthorized' | 'not-configured' | 'failed' | 'unreachable';

export class DeleteAccountError extends Error {
  constructor(readonly code: DeleteAccountErrorCode, message: string) {
    super(message);
    this.name = 'DeleteAccountError';
  }
}

export interface DeleteAccountDeps {
  auth: AuthService;
  database: CreativeNeuroDB;
  fetch: typeof fetch;
  /** `server`: Supabase is configured. `fake`: the browser's fake cloud (needs `clearFakeCloud`). */
  mode: 'server' | 'fake';
  clearFakeCloud?: (userId: string) => void | Promise<void>;
}

export async function deleteMyAccount(deps: DeleteAccountDeps): Promise<void> {
  const state = deps.auth.getState();
  if (state.status !== 'signedIn') throw new DeleteAccountError('not-signed-in', 'Not signed in.');
  const userId = state.user.id;
  if (deps.mode === 'fake') {
    await deps.clearFakeCloud?.(userId);
  } else {
    const token = await deps.auth.getAccessToken();
    if (!token) throw new DeleteAccountError('not-signed-in', 'Not signed in.');
    let response: Response;
    try {
      response = await deps.fetch(DELETE_ACCOUNT_ENDPOINT, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    } catch {
      throw new DeleteAccountError('unreachable', 'The server could not be reached.');
    }
    if (!response.ok) {
      const code = response.status === 401 ? 'unauthorized' : response.status === 503 ? 'not-configured' : 'failed';
      throw new DeleteAccountError(code, `Deleting the account failed (HTTP ${response.status}).`);
    }
  }
  for (const entry of await deps.database.cloudCache.toArray()) {
    if (entry.ownerId === userId) await deps.database.cloudCache.delete(entry.id);
  }
  await deps.auth.signOut();
}

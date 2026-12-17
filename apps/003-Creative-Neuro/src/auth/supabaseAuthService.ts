/**
 * Real sign-in through Supabase Auth (Google). The only file besides `supabaseClient.ts` that
 * touches Supabase auth (ADR-0011). The Supabase client keeps the session in the browser, refreshes
 * it in the background, and reports sign-in / sign-out from other tabs through `onAuthStateChange`.
 */
import type { AuthService, AuthState } from './types.ts';

interface SupabaseSession {
  access_token: string;
  user: { id: string; email?: string; user_metadata?: { full_name?: string; name?: string } };
}

/** The part of the Supabase client this adapter uses. */
export interface SupabaseAuthClient {
  auth: {
    getSession(): Promise<{ data: { session: SupabaseSession | null } }>;
    onAuthStateChange(handler: (event: string, session: SupabaseSession | null) => void): {
      data: { subscription: { unsubscribe(): void } };
    };
    signInWithOAuth(args: { provider: 'google'; options: { redirectTo: string } }): Promise<{ error: unknown }>;
    signOut(): Promise<{ error: unknown }>;
  };
}

export function createSupabaseAuthService(client: SupabaseAuthClient): AuthService {
  let state: AuthState = { status: 'loading' };
  let accessToken: string | null = null;
  const listeners = new Set<() => void>();

  const apply = (session: SupabaseSession | null) => {
    accessToken = session?.access_token ?? null;
    const next: AuthState = session
      ? {
          status: 'signedIn',
          user: {
            id: session.user.id,
            email: session.user.email ?? '',
            name: session.user.user_metadata?.full_name ?? session.user.user_metadata?.name,
          },
        }
      : { status: 'signedOut' };
    const same =
      next.status === state.status &&
      (next.status !== 'signedIn' || (state.status === 'signedIn' && next.user.id === state.user.id));
    state = next;
    if (!same) listeners.forEach((l) => l());
  };

  client.auth.onAuthStateChange((_event, session) => apply(session));
  void client.auth.getSession().then(({ data }) => {
    // A change reported meanwhile is newer than the saved session read here.
    if (state.status === 'loading') apply(data.session);
  });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async signIn(returnTo) {
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnTo } });
      if (error) throw error instanceof Error ? error : new Error(String(error));
    },
    async signOut() {
      await client.auth.signOut();
      apply(null);
    },
    async getAccessToken() {
      return accessToken;
    },
  };
}

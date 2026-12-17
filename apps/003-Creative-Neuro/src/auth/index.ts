/**
 * The app's one sign-in service (#317). Everything else imports `getAuth` / `useAuth` from here.
 *   - Supabase env vars set (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`): real Google sign-in.
 *   - Not set, in development or the E2E build: the fake sign-in (a button that signs in; no network).
 *   - Not set in a normal production build: sign-in is refused with a configuration error.
 * To get the bearer token for our own server functions: `await getAuth().getAccessToken()`.
 */
import { useSyncExternalStore } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthService, AuthState } from './types.ts';
import { createBrowserAuthStorage, createFakeAuthService, createMemoryAuthStorage } from './fakeAuthService.ts';
import { createSupabaseAuthService } from './supabaseAuthService.ts';

export type { AuthService, AuthState, SignedInUser } from './types.ts';

function createUnconfiguredAuthService(): AuthService {
  return {
    getState: (): AuthState => ({ status: 'signedOut' }),
    subscribe: () => () => {},
    signIn: () => Promise.reject(new Error('Sign-in is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.')),
    signOut: async () => {},
    getAccessToken: async () => null,
  };
}

let supabaseClient: SupabaseClient | null | undefined;

/**
 * The one Supabase client of the app (publishable key, acts as the signed-in user), shared by
 * sign-in and the cloud database; null when Supabase is not configured.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (supabaseClient === undefined) {
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
    supabaseClient =
      url && key
        ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
        : null;
  }
  return supabaseClient;
}

function createAuth(): AuthService {
  const client = getSupabaseClient();
  if (client) return createSupabaseAuthService(client);
  if (import.meta.env.DEV || import.meta.env.MODE === 'e2e') {
    return createFakeAuthService({
      // Without a browser (unit tests of code that only asks for a token) there is nothing to remember: signed out.
      storage: typeof window === 'undefined' ? createMemoryAuthStorage() : createBrowserAuthStorage(),
      // The real sign-in comes back from Google by a redirect; the fake reloads at the same link.
      navigate: (url) => window.location.assign(url),
    });
  }
  return createUnconfiguredAuthService();
}

let auth: AuthService | null = null;

export function getAuth(): AuthService {
  return (auth ??= createAuth());
}

export function useAuth(): AuthState {
  const service = getAuth();
  return useSyncExternalStore(service.subscribe, service.getState, service.getState);
}

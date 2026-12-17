/**
 * #317 — The Supabase sign-in adapter, against a fake Supabase auth client (the system boundary).
 */
import { describe, it, expect } from 'vitest';
import { createSupabaseAuthService, type SupabaseAuthClient } from '../src/auth/supabaseAuthService.ts';

type Session = { access_token: string; user: { id: string; email?: string; user_metadata?: { full_name?: string } } } | null;

function fakeClient(initial: Session) {
  let session = initial;
  const handlers = new Set<(event: string, session: Session) => void>();
  const calls: Array<{ method: string; args?: unknown }> = [];
  const client: SupabaseAuthClient = {
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (handler) => {
        handlers.add(handler);
        return { data: { subscription: { unsubscribe: () => handlers.delete(handler) } } };
      },
      signInWithOAuth: async (args) => {
        calls.push({ method: 'signInWithOAuth', args });
        return { error: null };
      },
      signOut: async () => {
        calls.push({ method: 'signOut' });
        session = null;
        handlers.forEach((h) => h('SIGNED_OUT', null));
        return { error: null };
      },
    },
  };
  return {
    client,
    calls,
    emit: (event: string, next: Session) => {
      session = next;
      handlers.forEach((h) => h(event, next));
    },
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const SESSION: Session = { access_token: 'tok-1', user: { id: 'u1', email: 'a@b.c', user_metadata: { full_name: 'Ada' } } };

describe('#317 Supabase sign-in adapter', () => {
  it('is loading until the saved session is read, then signed in with that user', async () => {
    const { client } = fakeClient(SESSION);
    const auth = createSupabaseAuthService(client);
    expect(auth.getState()).toEqual({ status: 'loading' });

    await tick();

    expect(auth.getState()).toEqual({ status: 'signedIn', user: { id: 'u1', email: 'a@b.c', name: 'Ada' } });
    expect(await auth.getAccessToken()).toBe('tok-1');
  });

  it('is signed out when no session was saved', async () => {
    const auth = createSupabaseAuthService(fakeClient(null).client);
    await tick();
    expect(auth.getState()).toEqual({ status: 'signedOut' });
    expect(await auth.getAccessToken()).toBeNull();
  });

  it('signs in with Google and asks to come back to the link that was opened', async () => {
    const { client, calls } = fakeClient(null);
    const auth = createSupabaseAuthService(client);

    await auth.signIn('https://neuro.example/?project=p-42');

    expect(calls).toEqual([
      { method: 'signInWithOAuth', args: { provider: 'google', options: { redirectTo: 'https://neuro.example/?project=p-42' } } },
    ]);
  });

  it('follows sign-in and sign-out reported by Supabase (also from another tab), and tells subscribers', async () => {
    const { client, emit } = fakeClient(null);
    const auth = createSupabaseAuthService(client);
    await tick();
    let notified = 0;
    auth.subscribe(() => notified++);

    emit('SIGNED_IN', SESSION);
    expect(auth.getState().status).toBe('signedIn');
    emit('TOKEN_REFRESHED', { ...SESSION!, access_token: 'tok-2' });
    expect(await auth.getAccessToken()).toBe('tok-2');
    emit('SIGNED_OUT', null);

    expect(auth.getState()).toEqual({ status: 'signedOut' });
    expect(notified).toBeGreaterThanOrEqual(2);
  });

  it('signOut asks Supabase to sign out', async () => {
    const { client, calls } = fakeClient(SESSION);
    const auth = createSupabaseAuthService(client);
    await tick();

    await auth.signOut();

    expect(calls).toEqual([{ method: 'signOut' }]);
    expect(auth.getState()).toEqual({ status: 'signedOut' });
  });
});

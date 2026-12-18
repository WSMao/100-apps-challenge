/**
 * #317 — Sign-in seam: who is signed in, sign in, sign out. Uses the fake sign-in (no network).
 */
import { describe, it, expect } from 'vitest';
import { createFakeAuthService, createMemoryAuthStorage } from '../src/auth/fakeAuthService.ts';

describe('#317 fake sign-in', () => {
  it('starts signed out', () => {
    const auth = createFakeAuthService({ storage: createMemoryAuthStorage(), navigate: () => {} });
    expect(auth.getState()).toEqual({ status: 'signedOut' });
  });

  it('signing in from a link goes back to that link, signed in', async () => {
    const navigated: string[] = [];
    const auth = createFakeAuthService({ storage: createMemoryAuthStorage(), navigate: (url) => navigated.push(url) });

    await auth.signIn('https://neuro.example/?project=p-42');

    expect(navigated).toEqual(['https://neuro.example/?project=p-42']);
    expect(auth.getState().status).toBe('signedIn');
  });

  it('stays signed in after a reload (a new service on the same browser storage)', async () => {
    const storage = createMemoryAuthStorage();
    await createFakeAuthService({ storage, navigate: () => {} }).signIn('/');

    const reloaded = createFakeAuthService({ storage, navigate: () => {} });

    expect(reloaded.getState().status).toBe('signedIn');
    expect(await reloaded.getAccessToken()).toEqual(expect.any(String));
  });

  it('signing out returns to signed out, and another tab signs out too', async () => {
    const storage = createMemoryAuthStorage();
    const tabA = createFakeAuthService({ storage, navigate: () => {} });
    const tabB = createFakeAuthService({ storage, navigate: () => {} });
    await tabA.signIn('/');
    expect(tabB.getState().status).toBe('signedIn');
    let notified = 0;
    tabB.subscribe(() => notified++);

    await tabA.signOut();

    expect(tabA.getState()).toEqual({ status: 'signedOut' });
    expect(tabB.getState()).toEqual({ status: 'signedOut' });
    expect(notified).toBe(1);
    expect(await tabA.getAccessToken()).toBeNull();
  });
});

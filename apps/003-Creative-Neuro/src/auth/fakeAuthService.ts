/**
 * Fake sign-in (#317): no network, no Google. Used by unit tests, the E2E build and `pnpm dev`
 * while no Supabase project is configured. The session lives in a small storage that every tab of
 * the browser shares, like Supabase's own session, so reloads and other tabs behave the same.
 */
import type { AuthService, AuthState, SignedInUser } from './types.ts';

export interface AuthStorage {
  read(): string | null;
  write(value: string | null): void;
  /** Called when the stored value changed (the browser version fires only for other tabs). */
  onChange(listener: () => void): () => void;
}

export function createMemoryAuthStorage(): AuthStorage {
  let value: string | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    write(next) {
      value = next;
      listeners.forEach((l) => l());
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The browser's localStorage; the `storage` event only fires in the other tabs, as wanted. */
export function createBrowserAuthStorage(
  key = 'creative-neuro:fake-session',
  target: Window = window
): AuthStorage {
  return {
    read: () => target.localStorage.getItem(key),
    write(value) {
      if (value === null) target.localStorage.removeItem(key);
      else target.localStorage.setItem(key, value);
    },
    onChange(listener) {
      const handler = (event: StorageEvent) => {
        if (event.key === key || event.key === null) listener();
      };
      target.addEventListener('storage', handler);
      return () => target.removeEventListener('storage', handler);
    },
  };
}

export const FAKE_USER: SignedInUser = { id: 'fake-user', email: 'fake.user@example.com', name: 'Fake User' };
const FAKE_TOKEN = 'fake-access-token';

export function createFakeAuthService(deps: {
  storage: AuthStorage;
  /** Where the browser goes after sign-in (the real one is a redirect back from Google). */
  navigate: (url: string) => void;
}): AuthService {
  const { storage, navigate } = deps;
  const listeners = new Set<() => void>();
  const read = (): AuthState => (storage.read() ? { status: 'signedIn', user: FAKE_USER } : { status: 'signedOut' });
  let state = read();
  const refresh = () => {
    const next = read();
    if (next.status === state.status) return;
    state = next;
    listeners.forEach((l) => l());
  };
  storage.onChange(refresh);
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async signIn(returnTo) {
      storage.write(FAKE_TOKEN);
      refresh();
      navigate(returnTo);
    },
    async signOut() {
      storage.write(null);
      refresh();
    },
    async getAccessToken() {
      return storage.read();
    },
  };
}

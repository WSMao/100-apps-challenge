/**
 * Sign-in seam (#317, ADR-0011 "降低綁定" 2): the rest of the app only asks who is signed in, signs in
 * and signs out through `AuthService`. Nothing outside src/auth calls Supabase auth directly.
 */

export interface SignedInUser {
  id: string;
  email: string;
  name?: string;
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; user: SignedInUser };

export interface AuthService {
  getState(): AuthState;
  subscribe(listener: () => void): () => void;
  /** Starts Google sign-in; afterwards the browser is back at `returnTo` (the link that was opened). */
  signIn(returnTo: string): Promise<void>;
  /** Signs out; every other tab of this browser signs out too. */
  signOut(): Promise<void>;
  /** Bearer token for our own server functions (`/api/ai`, ...); null when signed out. */
  getAccessToken(): Promise<string | null>;
}

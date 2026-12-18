/**
 * Who may use the AI proxy (#318). The platform-independent core (`server/aiProxy.ts`) takes a
 * `verifyAccessToken` function; these are the ones that can be plugged in.
 *
 * - `createSupabaseTokenVerifier`: asks Supabase who the token belongs to (`GET /auth/v1/user`) with the
 *   publishable key and the user's token. No secret key; nothing the browser says about the user is trusted.
 * - `createDevTokenVerifier`: the verifier of the Vite dev server. The fake sign-in's token is accepted
 *   only when Supabase is NOT configured (the same rule the front end uses to pick the fake sign-in).
 *   A serverless deployment must use `createSupabaseTokenVerifier` only, never this one.
 */

/** Resolves true for a valid token, false for an invalid or expired one; rejects when it cannot tell. */
export type AccessTokenVerifier = (token: string) => Promise<boolean>;

/** The token of the front end's fake sign-in (`src/auth/fakeAuthService.ts`). */
export const FAKE_ACCESS_TOKEN = 'fake-access-token';

import { isMcpClientToken } from './tokenClaims';

export interface SupabaseVerifierConfig {
  url: string;
  publishableKey: string;
  fetch: typeof fetch;
}

/** Resolves the user id a token belongs to, null for an invalid or expired one; rejects when it cannot tell. */
export type UserResolver = (token: string) => Promise<string | null>;

export function createSupabaseUserResolver(config: SupabaseVerifierConfig): UserResolver {
  const endpoint = `${config.url.replace(/\/+$/, '')}/auth/v1/user`;
  return async (token) => {
    const response = await config.fetch(endpoint, {
      method: 'GET',
      headers: { apikey: config.publishableKey, authorization: `Bearer ${token}` },
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`Supabase could not verify the token (HTTP ${response.status}).`);
    const user = (await response.json().catch(() => null)) as { id?: unknown } | null;
    return typeof user?.id === 'string' && user.id.length > 0 ? user.id : null;
  };
}

export function createSupabaseTokenVerifier(config: SupabaseVerifierConfig): AccessTokenVerifier {
  const resolve = createSupabaseUserResolver(config);
  // An MCP client's token (client_id claim) must not spend the user's AI quota: the AI proxy is for the web app itself.
  return async (token) => !isMcpClientToken(token) && (await resolve(token)) !== null;
}

export interface DevVerifierEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

export function createDevTokenVerifier(env: DevVerifierEnv, doFetch: typeof fetch): AccessTokenVerifier {
  const url = env.VITE_SUPABASE_URL?.trim();
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (url && publishableKey) return createSupabaseTokenVerifier({ url, publishableKey, fetch: doFetch });
  return async (token) => token === FAKE_ACCESS_TOKEN;
}

/**
 * The AI proxy as a serverless function (#319): a plain web `Request` -> `Response` handler around
 * `handleAiRequest`, so it does not depend on any Vercel-only API (ADR-0011, "降低綁定" point 3).
 *
 * It reads only the server environment: `GEMINI_API_KEY` and the Supabase project the front end signs in
 * against (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`; the same variables the build uses, so a
 * deployment's front end and function always talk to the same project). Preview and Production differ
 * only by these values. The token check is `createSupabaseTokenVerifier` only: the dev verifier (and its
 * fake sign-in token) must never be reachable from a deployment. Without Supabase variables every
 * request is refused.
 */
import { handleAiRequest } from './aiProxy';
import { createSupabaseTokenVerifier, type AccessTokenVerifier } from './aiProxyAuth';

export interface AiFunctionEnv {
  GEMINI_API_KEY?: string;
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

export function createAiFunction(env: AiFunctionEnv, doFetch: typeof fetch): (request: Request) => Promise<Response> {
  const url = env.VITE_SUPABASE_URL?.trim();
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  const verifyAccessToken: AccessTokenVerifier =
    url && publishableKey ? createSupabaseTokenVerifier({ url, publishableKey, fetch: doFetch }) : async () => false;
  return (request) => handleAiRequest(request, { apiKey: env.GEMINI_API_KEY, fetch: doFetch, verifyAccessToken });
}

/** The module Vercel runs: the environment and `fetch` are read per request, never at import time. */
export function createAiFunctionModule(): { fetch(request: Request): Promise<Response> } {
  return { fetch: (request) => createAiFunction(process.env, fetch)(request) };
}

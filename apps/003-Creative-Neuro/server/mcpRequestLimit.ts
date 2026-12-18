/**
 * The request limit of the MCP server (#332): how many tool requests one user's external AI may make in a time window.
 * Counted in the Supabase table `mcp_requests` through a database function (supabase/migrations), as the USER (publishable key
 * + the user's token): no secret key. Behind a seam so tests use `createMemoryRequestLimiter`.
 */

import { callRpc, type SupabaseRpcClient } from './supabaseRpc';

export const MCP_REQUEST_LIMIT = 60;
export const MCP_REQUEST_WINDOW_MS = 60_000;

export type LimitDecision = { allowed: true } | { allowed: false; limit: number; windowSeconds: number };

/** Counts one request for the current user and says whether it may go on. */
export interface RequestLimiter {
  take(): Promise<LimitDecision>;
}

export interface LimitOptions {
  limit?: number;
  windowMs?: number;
  now?: () => number;
}

export function createMemoryRequestLimiter({ limit = MCP_REQUEST_LIMIT, windowMs = MCP_REQUEST_WINDOW_MS, now = Date.now }: LimitOptions = {}): RequestLimiter {
  let times: number[] = [];
  return {
    async take() {
      const current = now();
      times = times.filter((time) => time > current - windowMs);
      times.push(current);
      return times.length > limit ? { allowed: false, limit, windowSeconds: Math.round(windowMs / 1000) } : { allowed: true };
    },
  };
}

export interface SupabaseLimitOptions {
  limit?: number;
  windowMs?: number;
}

/**
 * Counts in the database function `mcp_take_request` (SECURITY DEFINER, owner = auth.uid()): the table is closed to the user's
 * own token, so an outside AI holding it cannot delete its rows or add rows for someone else. The function drops the user's
 * rows older than the window, records this request, and says whether the count is still within the limit.
 */
export function createSupabaseRequestLimiter(client: SupabaseRpcClient, { limit = MCP_REQUEST_LIMIT, windowMs = MCP_REQUEST_WINDOW_MS }: SupabaseLimitOptions = {}): RequestLimiter {
  const windowSeconds = Math.round(windowMs / 1000);
  return {
    async take() {
      const allowed = await callRpc(client, 'mcp_take_request', { p_limit: limit, p_window_seconds: windowSeconds });
      return allowed === true ? { allowed: true } : { allowed: false, limit, windowSeconds };
    },
  };
}

/** Counts one request; null when it may go on, else the tool answer that refuses it (shared by every tool that counts). */
export async function refusalByLimit(limiter: RequestLimiter | undefined): Promise<{ isError: true; content: Array<{ type: 'text'; text: string }> } | null> {
  const refuse = (text: string) => ({ isError: true as const, content: [{ type: 'text' as const, text }] });
  try {
    const decision = await limiter?.take();
    if (decision && !decision.allowed) return refuse(`Request limit reached: at most ${decision.limit} requests every ${decision.windowSeconds} seconds. Wait a moment and try again.`);
  } catch {
    return refuse('Neuro could not check the request limit right now. Try again in a moment.');
  }
  return null;
}

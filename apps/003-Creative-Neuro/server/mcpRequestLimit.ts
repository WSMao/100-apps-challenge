/**
 * The request limit of the MCP server (#332): how many tool requests one user's external AI may make in a time window.
 * Counted in the Supabase table `mcp_requests` (supabase/migrations), as the USER (publishable key + the user's token, Row
 * Level Security): no secret key. Behind a seam so tests use `createMemoryRequestLimiter`.
 */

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

interface QueryResult {
  count?: number | null;
  error: { message: string } | null;
}

/** The part of the Supabase query builder used here (awaiting it runs the query). */
interface LimitQuery extends PromiseLike<QueryResult> {
  select(columns: string, options: { count: 'exact'; head: true }): LimitQuery;
  insert(values: Record<string, unknown>): LimitQuery;
  delete(): LimitQuery;
  gte(column: string, value: string): LimitQuery;
  lt(column: string, value: string): LimitQuery;
}

export interface SupabaseLimitClient {
  from(table: 'mcp_requests'): LimitQuery;
}

const check = ({ error }: QueryResult): void => {
  if (error) throw new Error(error.message);
};

export function createSupabaseRequestLimiter(client: SupabaseLimitClient, { limit = MCP_REQUEST_LIMIT, windowMs = MCP_REQUEST_WINDOW_MS, now = Date.now }: LimitOptions = {}): RequestLimiter {
  return {
    async take() {
      const since = new Date(now() - windowMs).toISOString();
      // The owner column is filled in by the database (auth.uid()), so this row is always the caller's own.
      check(await client.from('mcp_requests').insert({}));
      const counted = await client.from('mcp_requests').select('id', { count: 'exact', head: true }).gte('created_at', since);
      check(counted);
      // Old rows are of no use any more: keep the table small.
      await client.from('mcp_requests').delete().lt('created_at', since);
      return (counted.count ?? 0) > limit ? { allowed: false, limit, windowSeconds: Math.round(windowMs / 1000) } : { allowed: true };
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

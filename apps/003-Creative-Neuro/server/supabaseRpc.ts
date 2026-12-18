/**
 * The one way the MCP server reaches its own bookkeeping tables (request counting, undo snapshots): Postgres functions
 * called through `rpc` as the user (supabase/migrations/20261218020000_mcp_security.sql). The tables themselves are closed to
 * the user's token, so an outside AI holding that token cannot rewrite its own request count or forge undo snapshots.
 * Behind a seam so tests use a small in-memory fake of exactly these functions.
 */
export interface SupabaseRpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/** Calls the database function and returns its result; throws the database's message when it fails. */
export async function callRpc(client: SupabaseRpcClient, fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

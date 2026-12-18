/**
 * A small fake of Supabase's `rpc` for the MCP server tests (#250 review fixes): the SECURITY DEFINER functions of
 * supabase/migrations/20261218020000_mcp_security.sql, in memory. The server reaches those tables ONLY through these
 * functions, so the fake client has `rpc` and nothing else (no `from`): a test cannot pass by touching a table directly.
 * The owner is the user the client was made for (the database's `auth.uid()`), never an argument.
 */
import type { SupabaseRpcClient } from '../../server/supabaseRpc.ts';

export interface RpcCall {
  fn: string;
  args: Record<string, unknown>;
  userId: string;
}

interface SnapshotRow {
  id: number;
  userId: string;
  projectId: string;
  data: unknown;
  versionAfter: number;
}

export interface FakeRpcOptions {
  /** The database clock (ms). */
  now?: () => number;
  /** Whether a project is the user's own (the snapshot function checks it). Default: yes. */
  ownsProject?: (userId: string, projectId: string) => boolean;
  /** Every call fails with this message (the function is missing, the database is down, ...). */
  failWith?: string;
}

export function createFakeRpcDatabase({ now = Date.now, ownsProject = () => true, failWith }: FakeRpcOptions = {}) {
  const requests: Array<{ userId: string; at: number }> = [];
  const snapshots: SnapshotRow[] = [];
  const calls: RpcCall[] = [];
  let nextId = 1;

  const handlers: Record<string, (userId: string, args: Record<string, any>) => unknown> = {
    mcp_take_request(userId, { p_limit, p_window_seconds }) {
      const cutoff = now() - Number(p_window_seconds) * 1000;
      requests.splice(0, requests.length, ...requests.filter((r) => !(r.userId === userId && r.at <= cutoff)));
      requests.push({ userId, at: now() });
      return requests.filter((r) => r.userId === userId).length <= Number(p_limit);
    },
    mcp_snapshot_add(userId, { p_project_id, p_data, p_version_after, p_keep }) {
      if (!ownsProject(userId, p_project_id)) throw new Error('project not found');
      snapshots.push({ id: nextId++, userId, projectId: p_project_id, data: p_data, versionAfter: Number(p_version_after) });
      const mine = snapshots.filter((s) => s.userId === userId && s.projectId === p_project_id);
      const drop = new Set(mine.slice(0, Math.max(0, mine.length - Number(p_keep))).map((s) => s.id));
      snapshots.splice(0, snapshots.length, ...snapshots.filter((s) => !drop.has(s.id)));
      return null;
    },
    mcp_snapshot_latest(userId, { p_project_id }) {
      const found = snapshots.filter((s) => s.userId === userId && s.projectId === p_project_id).at(-1);
      return found ? { id: found.id, project_id: found.projectId, data: found.data, version_after: found.versionAfter } : null;
    },
    mcp_snapshot_set_version(userId, { p_id, p_version_after }) {
      const found = snapshots.find((s) => s.userId === userId && String(s.id) === String(p_id));
      if (found) found.versionAfter = Number(p_version_after);
      return null;
    },
    mcp_snapshot_remove(userId, { p_id }) {
      snapshots.splice(0, snapshots.length, ...snapshots.filter((s) => !(s.userId === userId && String(s.id) === String(p_id))));
      return null;
    },
    mcp_snapshot_clear(userId, { p_project_id }) {
      snapshots.splice(0, snapshots.length, ...snapshots.filter((s) => !(s.userId === userId && s.projectId === p_project_id)));
      return null;
    },
  };

  return {
    calls,
    requests,
    snapshots,
    /** The Supabase client of one signed-in user. */
    clientFor(userId: string): SupabaseRpcClient {
      return {
        async rpc(fn, args = {}) {
          calls.push({ fn, args, userId });
          if (failWith) return { data: null, error: { message: failWith } };
          const handler = handlers[fn];
          if (!handler) return { data: null, error: { message: `Could not find the function public.${fn}` } };
          try {
            return { data: handler(userId, args) ?? null, error: null };
          } catch (error) {
            return { data: null, error: { message: error instanceof Error ? error.message : String(error) } };
          }
        },
      };
    },
  };
}

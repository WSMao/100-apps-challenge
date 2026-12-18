/**
 * The cloud rows in a real Supabase database (#320): table `projects` from
 * supabase/migrations. The only file besides `src/auth/` that talks to Supabase (ADR-0011).
 * Runs as the signed-in user with the publishable key, so Row Level Security limits every call to
 * that user's own rows; the owner column is filled in by the database. No secret key is used.
 */
import type { CloudProjectRow, CloudProjectRows, CloudProjectSummaryRow } from './cloudRows.ts';

interface QueryResult<T> {
  data: T | null;
  error: { message: string } | null;
}

/** The part of the Supabase query builder this adapter uses (awaiting it runs the query). */
interface Query extends PromiseLike<QueryResult<Array<Record<string, unknown>>>> {
  select(columns: string): Query;
  eq(column: string, value: string | number): Query;
  order(column: string, options: { ascending: boolean }): Query;
  maybeSingle(): PromiseLike<QueryResult<Record<string, unknown>>>;
  insert(values: Record<string, unknown>): Query;
  update(values: Record<string, unknown>): Query;
  delete(): Query;
}

export interface SupabaseDataClient {
  from(table: 'projects'): Query;
}

const SUMMARY_COLUMNS = 'id,name,description,page_count,project_updated_at';

const summaryOf = (row: Record<string, unknown>): CloudProjectSummaryRow => ({
  id: row.id as string,
  name: row.name as string,
  description: (row.description as string) ?? '',
  pageCount: Number(row.page_count),
  projectUpdatedAt: Number(row.project_updated_at),
});

const check = <T>(result: QueryResult<T>): T | null => {
  if (result.error) throw new Error(result.error.message);
  return result.data;
};

const columnsOf = (row: Omit<CloudProjectRow, 'version'>): Record<string, unknown> => ({
  id: row.id,
  name: row.name,
  description: row.description,
  page_count: row.pageCount,
  project_updated_at: row.projectUpdatedAt,
  data: row.data,
});

export function createSupabaseCloudRows(client: SupabaseDataClient): CloudProjectRows {
  return {
    async get(id): Promise<CloudProjectRow | null> {
      const row = check(await client.from('projects').select(`${SUMMARY_COLUMNS},data,version`).eq('id', id).maybeSingle());
      return row ? { ...summaryOf(row), data: row.data as CloudProjectRow['data'], version: Number(row.version) } : null;
    },
    async getVersion(id) {
      const row = check(await client.from('projects').select('version').eq('id', id).maybeSingle());
      return row ? Number(row.version) : null;
    },
    async list() {
      const rows = check(await client.from('projects').select(SUMMARY_COLUMNS).order('project_updated_at', { ascending: false }));
      return (rows ?? []).map(summaryOf);
    },
    async listWithPages() {
      // `data->pages` is read inside the database: the nodes and edges (most of a project) are not transferred.
      const rows = check(await client.from('projects').select(`${SUMMARY_COLUMNS},pages:data->pages`).order('project_updated_at', { ascending: false }));
      return (rows ?? []).map((row) => ({ ...summaryOf(row), pages: (row.pages ?? {}) as CloudProjectRow['data']['pages'] }));
    },
    async insert(row) {
      const written = check(await client.from('projects').insert(columnsOf(row)).select('version'));
      const version = Number(written?.[0]?.version);
      if (!Number.isFinite(version)) throw new Error('The cloud did not report the saved version.');
      return version;
    },
    async updateIfVersion(row, baseVersion) {
      // One statement: the database applies it only to the row whose version still equals the base.
      const written = check(
        await client.from('projects').update(columnsOf(row)).eq('id', row.id).eq('version', baseVersion).select('version')
      );
      if (!written || written.length === 0) return null;
      const version = Number(written[0].version);
      if (!Number.isFinite(version)) throw new Error('The cloud did not report the saved version.');
      return version;
    },
    async remove(id) {
      check(await client.from('projects').delete().eq('id', id));
    },
  };
}

/**
 * A cloud Project Repository straight over `CloudProjectRows`, for server code (#330). The server builds one per
 * request from the caller's own Supabase connection, so Row Level Security limits it to that user's projects and
 * nothing is shared between users. It never touches the browser-side routing in `src/db`, IndexedDB, or the offline
 * cache; a project it returns is always a cloud project.
 */
import type { ProjectRepository } from '../src/db/index.ts';
import { cloudRowOfRecord, recordOfCloudRow, summaryOfCloudRow } from '../src/cloud/cloudProjectRepository.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';

export function createRowsProjectRepository(rows: CloudProjectRows): ProjectRepository {
  return {
    async load(projectId) {
      const row = await rows.get(projectId);
      return row ? recordOfCloudRow(row) : null;
    },
    async save(record) {
      const row = cloudRowOfRecord(record);
      const existing = await rows.get(record.id);
      if (!existing) await rows.insert(row);
      else if ((await rows.updateIfVersion(row, existing.version)) === null) throw new Error('The cloud refused the update: the project changed.');
    },
    async list() {
      // Last updated first, whatever order the database adapter returns.
      return (await rows.list()).map(summaryOfCloudRow).sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async delete(projectId) {
      await rows.remove(projectId);
    },
  };
}

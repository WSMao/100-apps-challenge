/**
 * A plain cloud Project Repository over `CloudProjectRows`, without the offline cache or sync: a test helper for
 * tests that only need cloud projects to exist (routing, links, export, assets). The app uses
 * `createSyncedCloudRepository`.
 */
import type { ProjectRepository } from '../../src/db/index.ts';
import { cloudRowOfRecord, recordOfCloudRow, summaryOfCloudRow } from '../../src/cloud/cloudProjectRepository.ts';
import type { CloudProjectRows } from '../../src/cloud/cloudRows.ts';

export function createCloudProjectRepository(rows: CloudProjectRows): ProjectRepository {
  return {
    async load(projectId) {
      const row = await rows.get(projectId);
      return row ? recordOfCloudRow(row) : null;
    },
    async save(record) {
      const row = cloudRowOfRecord(record);
      const existing = await rows.get(record.id);
      if (!existing) await rows.insert(row);
      else if ((await rows.updateIfVersion(row, existing.version)) === null) throw new Error('The cloud refused the update.');
    },
    async list() {
      return (await rows.list()).map(summaryOfCloudRow);
    },
    async delete(projectId) {
      await rows.remove(projectId);
    },
  };
}

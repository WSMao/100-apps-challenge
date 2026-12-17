/**
 * The cloud backend of the Project Repository (#320, ADR-0010): Store and canvas tools reach cloud
 * projects only through this interface; the database behind it is a `CloudProjectRows`.
 */
import type { ProjectRepository } from '../db/index.ts';
import { normalizeProjectRecord, isRepairableProjectRecord } from '../types/projectRecord.ts';
import { withoutTemporaryNodes } from '../utils/temporaryNodes.ts';
import type { ProjectSummary } from '../types/index.ts';
import type { CloudProjectRows } from './cloudRows.ts';

export function createCloudProjectRepository(rows: CloudProjectRows): ProjectRepository {
  return {
    async load(projectId) {
      const row = await rows.get(projectId);
      if (!row || !isRepairableProjectRecord(row.data)) return null;
      return { ...normalizeProjectRecord(row.data), location: { kind: 'cloud' } };
    },
    async save(record) {
      // A temporary preview node (#310) never reaches storage, here either.
      const data = { ...record, nodes: withoutTemporaryNodes(record.nodes), location: { kind: 'cloud' as const } };
      await rows.upsert({
        id: data.id,
        name: data.name,
        description: data.description ?? '',
        pageCount: data.pageIds?.length || Object.keys(data.pages || {}).length,
        projectUpdatedAt: data.updatedAt,
        data,
      });
    },
    async list() {
      return (await rows.list()).map(
        (row): ProjectSummary => ({
          id: row.id,
          name: row.name,
          description: row.description,
          updatedAt: row.projectUpdatedAt,
          pageCount: row.pageCount,
          locationKind: 'cloud',
        })
      );
    },
    async delete(projectId) {
      await rows.remove(projectId);
    },
  };
}

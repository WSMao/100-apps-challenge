/**
 * The cloud backend of the Project Repository (#320, ADR-0010): Store and canvas tools reach cloud
 * projects only through this interface; the database behind it is a `CloudProjectRows`.
 */
import type { ProjectRepository } from '../db/index.ts';
import { normalizeProjectRecord, isRepairableProjectRecord } from '../types/projectRecord.ts';
import { withoutTemporaryNodes } from '../utils/temporaryNodes.ts';
import type { ProjectSummary } from '../types/index.ts';
import type { ProjectRecord } from '../types/projectRecord.ts';
import type { CloudProjectRow, CloudProjectRows, CloudProjectSummaryRow } from './cloudRows.ts';

/** The sanitized project inside a cloud row, or null when it cannot be repaired. */
export function recordOfCloudRow(row: Pick<CloudProjectRow, 'data'>): ProjectRecord | null {
  if (!isRepairableProjectRecord(row.data)) return null;
  return { ...normalizeProjectRecord(row.data), location: { kind: 'cloud' } };
}

/** The row to store for a project. A temporary preview node (#310) never reaches storage, here either. */
export function cloudRowOfRecord(record: ProjectRecord): Omit<CloudProjectRow, 'version'> {
  const data = { ...record, nodes: withoutTemporaryNodes(record.nodes), location: { kind: 'cloud' as const } };
  return {
    id: data.id,
    name: data.name,
    description: data.description ?? '',
    pageCount: data.pageIds?.length || Object.keys(data.pages || {}).length,
    projectUpdatedAt: data.updatedAt,
    data,
  };
}

export const summaryOfCloudRow = (row: CloudProjectSummaryRow): ProjectSummary => ({
  id: row.id,
  name: row.name,
  description: row.description,
  updatedAt: row.projectUpdatedAt,
  pageCount: row.pageCount,
  locationKind: 'cloud',
});

export function createCloudProjectRepository(rows: CloudProjectRows): ProjectRepository {
  return {
    async load(projectId) {
      const row = await rows.get(projectId);
      return row ? recordOfCloudRow(row) : null;
    },
    async save(record) {
      await rows.upsert(cloudRowOfRecord(record));
    },
    async list() {
      return (await rows.list()).map(summaryOfCloudRow);
    },
    async delete(projectId) {
      await rows.remove(projectId);
    },
  };
}

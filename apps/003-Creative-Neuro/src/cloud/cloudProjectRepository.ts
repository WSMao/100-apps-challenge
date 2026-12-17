/**
 * Conversions between a Project Record and a cloud row (#320). The cloud Project Repository itself is
 * `syncedCloudRepository.ts`.
 */
import { normalizeProjectRecord, isRepairableProjectRecord } from '../types/projectRecord.ts';
import { withoutTemporaryNodes } from '../utils/temporaryNodes.ts';
import type { ProjectSummary } from '../types/index.ts';
import type { ProjectRecord } from '../types/projectRecord.ts';
import type { CloudProjectRow, CloudProjectSummaryRow } from './cloudRows.ts';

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

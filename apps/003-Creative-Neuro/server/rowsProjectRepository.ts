/**
 * A cloud Project Repository straight over `CloudProjectRows`, for server code (#330). The server builds one per
 * request from the caller's own Supabase connection, so Row Level Security limits it to that user's projects and
 * nothing is shared between users. It never touches the browser-side routing in `src/db`, IndexedDB, or the offline
 * cache; a project it returns is always a cloud project.
 *
 * #332 adds the version-aware part: a tool batch loads a project together with its cloud `version` and saves it back
 * only if that version is still the current one, so it never overwrites an edit made in between.
 */
import type { ProjectRepository } from '../src/db/index.ts';
import { cloudRowOfRecord, recordOfCloudRow, summaryOfCloudRow } from '../src/cloud/cloudProjectRepository.ts';
import type { CloudProjectRows } from '../src/cloud/cloudRows.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

export interface PageOutline {
  id: string;
  title: string;
  order: number;
  hidden: boolean;
}

/** A project without its content: what `list_projects` shows. */
export interface ProjectOutline {
  id: string;
  name: string;
  description: string;
  updatedAt: number;
  pages: PageOutline[];
}

export function pageOutlinesOf(pages: ProjectRecord['pages']): PageOutline[] {
  return Object.values(pages ?? {})
    .sort((a, b) => a.order - b.order)
    .map((page) => ({ id: page.id, title: page.title ?? page.name ?? '', order: page.order, hidden: page.hidden === true }));
}

export interface VersionedProject {
  record: ProjectRecord;
  /** The cloud version the record was read at. */
  version: number;
}

export interface VersionedProjectRepository extends ProjectRepository {
  /** Every project's outline (name, pages), newest first, without loading the projects' content. Absent: callers load each project. */
  listOutlines?(): Promise<ProjectOutline[]>;
  /** The project and the cloud version it was read at; null when it is not one of the user's cloud projects. */
  loadVersioned(projectId: string): Promise<VersionedProject | null>;
  /** Adds a NEW project; rejects when the id is already taken. */
  create(record: ProjectRecord): Promise<void>;
  /** Replaces the project only when the cloud is still at `baseVersion`. False when it changed (or is gone): nothing was written. */
  saveIfVersion(record: ProjectRecord, baseVersion: number): Promise<boolean>;
  /** Like `saveIfVersion`, but resolves to the new cloud version (#336), or null when nothing was written. */
  saveVersioned(record: ProjectRecord, baseVersion: number): Promise<number | null>;
}

export function createRowsProjectRepository(rows: CloudProjectRows): VersionedProjectRepository {
  return {
    async load(projectId) {
      const row = await rows.get(projectId);
      return row ? recordOfCloudRow(row) : null;
    },
    async loadVersioned(projectId) {
      const row = await rows.get(projectId);
      const record = row ? recordOfCloudRow(row) : null;
      return row && record ? { record, version: row.version } : null;
    },
    async create(record) {
      await rows.insert(cloudRowOfRecord(record));
    },
    async saveIfVersion(record, baseVersion) {
      return (await rows.updateIfVersion(cloudRowOfRecord(record), baseVersion)) !== null;
    },
    async saveVersioned(record, baseVersion) {
      return rows.updateIfVersion(cloudRowOfRecord(record), baseVersion);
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
    async listOutlines() {
      return (await rows.listWithPages())
        .map((row) => ({ id: row.id, name: row.name, description: row.description, updatedAt: row.projectUpdatedAt, pages: pageOutlinesOf(row.pages) }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },
    async delete(projectId) {
      await rows.remove(projectId);
    },
  };
}

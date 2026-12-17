/**
 * Taking cloud data with you (#326, #315 point 8). A cloud project downloads as a normal `.neuro.json`
 * with its images embedded (`exportProjectAsJsonWithAssets` reads them by project id), so it imports
 * again as a local project. "Export all" downloads one such file per cloud project: no zip library is
 * needed and every file is importable on its own (browsers may ask once to allow several downloads).
 */
import { db, repositoryFor, type CreativeNeuroDB } from '../db/index.ts';
import { downloadTextFile, exportProjectAsJsonWithAssets } from '../utils/exportUtils.ts';

export interface CloudExportDeps {
  database?: CreativeNeuroDB;
  download?: (content: string, fileName: string) => void;
}

const fileNameFor = (name: string, taken: Set<string>): string => {
  const base = (name || 'untitled').replace(/[\\/:*?"<>|]/g, '_');
  let candidate = `${base}.neuro.json`;
  for (let n = 2; taken.has(candidate); n++) candidate = `${base} (${n}).neuro.json`;
  taken.add(candidate);
  return candidate;
};

/** Downloads one cloud project; false when it is not found among the account's cloud projects. */
export async function exportCloudProject(projectId: string, deps: CloudExportDeps = {}, taken = new Set<string>()): Promise<boolean> {
  const database = deps.database ?? db;
  const repo = repositoryFor(database);
  const isCloud = (await repo.list()).some((s) => s.id === projectId && s.locationKind === 'cloud');
  const record = isCloud ? await repo.load(projectId) : null;
  if (!record) return false;
  const content = await exportProjectAsJsonWithAssets(record, database);
  (deps.download ?? downloadTextFile)(content, fileNameFor(record.name, taken));
  return true;
}

/** Downloads every cloud project of the signed-in account; resolves to how many were downloaded. */
export async function exportAllCloudProjects(deps: CloudExportDeps = {}): Promise<number> {
  const database = deps.database ?? db;
  const cloud = (await repositoryFor(database).list()).filter((s) => s.locationKind === 'cloud');
  const taken = new Set<string>();
  let count = 0;
  for (const summary of cloud) if (await exportCloudProject(summary.id, deps, taken)) count++;
  return count;
}

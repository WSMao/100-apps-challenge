/**
 * Canvas Tools - the app's Asset source (browser storage: local IndexedDB, or the cloud for cloud projects)
 * Path: src/canvasTools/appAssetSource.ts
 *
 * Kept out of the `canvasTools` index on purpose: server code imports the index and must not pull in `db`.
 */
import { CreativeNeuroDB, db, getAssetsForProject } from '../db/index.ts';
import type { ImageAssetSource } from './assets.ts';

export function appAssetSource(database: CreativeNeuroDB = db): ImageAssetSource {
  return (projectId) => getAssetsForProject(projectId, database);
}

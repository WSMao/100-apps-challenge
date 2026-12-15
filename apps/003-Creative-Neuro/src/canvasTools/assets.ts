/**
 * Canvas Tools - the project's image Assets, loaded before a batch runs
 * Path: src/canvasTools/assets.ts
 */
import { CreativeNeuroDB, db, getAssetsForProject } from '../db/index.ts';
import type { ImageAssetInfo, ImageAssetLookup } from './types.ts';

/** Every image Asset of `projectId`, for `executeCanvasToolCalls(store, calls, { assets })`. */
export async function loadProjectAssets(projectId: string, database: CreativeNeuroDB = db): Promise<ImageAssetLookup> {
  const assets = new Map<string, ImageAssetInfo>();
  for (const asset of await getAssetsForProject(projectId, database)) {
    assets.set(asset.id, { fileName: asset.fileName, width: asset.width, height: asset.height });
  }
  return assets;
}

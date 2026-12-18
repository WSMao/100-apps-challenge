/**
 * Canvas Tools - the project's image Assets, loaded before a batch runs
 * Path: src/canvasTools/assets.ts
 *
 * The caller says where the Assets come from (local, cloud, a test fake): this module reads no
 * storage by itself, so a server can run the tools without IndexedDB.
 */
import type { ImageAssetInfo, ImageAssetLookup } from './types.ts';

/** One Asset a source lists: its id and what the tools need to know about the image. */
export interface ImageAssetEntry extends ImageAssetInfo {
  id: string;
}

/** Lists the image Assets of one project. */
export type ImageAssetSource = (projectId: string) => Promise<readonly ImageAssetEntry[]>;

/** Every image Asset of `projectId` from `source`, for `executeCanvasToolCalls(store, calls, { assets })`. */
export async function loadProjectAssets(projectId: string, source: ImageAssetSource): Promise<ImageAssetLookup> {
  const assets = new Map<string, ImageAssetInfo>();
  for (const asset of await source(projectId)) {
    assets.set(asset.id, { fileName: asset.fileName, width: asset.width, height: asset.height });
  }
  return assets;
}

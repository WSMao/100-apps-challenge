/**
 * Assets (images) of cloud projects (#321, ADR-0010): they live in cloud file storage, one file per
 * image under `<owner>/<project>/<asset>` plus a small `.meta.json` next to it for the details
 * (mime type, size, file name). The `CloudFiles` underneath is the system boundary: Supabase Storage
 * in production, a fake with the same owner-only rule for dev and tests.
 */
import type { AssetRecord } from '../db/index.ts';
import { dataUrlToBlob } from '../db/index.ts';

export interface CloudFiles {
  /** Writes (or replaces) a file. Refused when the path is not under the signed-in account's folder. */
  put(path: string, blob: Blob): Promise<void>;
  /** The file, or null when there is none (or it belongs to someone else). */
  get(path: string): Promise<Blob | null>;
  /** Full paths of the files under a folder prefix (own files only). */
  list(prefix: string): Promise<string[]>;
  remove(paths: string[]): Promise<void>;
}

export interface CloudAssetStore {
  put(asset: AssetRecord): Promise<void>;
  get(projectId: string, assetId: string): Promise<AssetRecord | null>;
  list(projectId: string): Promise<AssetRecord[]>;
  remove(projectId: string, assetId: string): Promise<void>;
  /** Deletes every image of a project. */
  removeProject(projectId: string): Promise<void>;
  /** Ids of every project folder that holds files for the signed-in account (also folders of projects that no longer exist). */
  projectIds(): Promise<string[]>;
  /** The images of a project without downloading them; `createdAt` is null while the details file is not there yet. */
  describe(projectId: string): Promise<Array<{ id: string; createdAt: number | null }>>;
}

type Meta = Pick<AssetRecord, 'mimeType' | 'fileName' | 'width' | 'height' | 'createdAt'>;

const META_SUFFIX = '.meta.json';

export function createCloudAssetStore(files: CloudFiles, currentUserId: () => string | null): CloudAssetStore {
  const owner = (): string => {
    const id = currentUserId();
    if (!id) throw new Error('Not signed in: cloud images cannot be reached.');
    return id;
  };
  const folder = (projectId: string) => `${owner()}/${encodeURIComponent(projectId)}/`;
  const pathOf = (projectId: string, assetId: string) => `${folder(projectId)}${encodeURIComponent(assetId)}`;

  /** The details file next to an image; missing, unreadable or broken means defaults, never a failed read of the image. */
  const readMeta = async (path: string): Promise<Partial<Meta>> => {
    try {
      const metaBlob = await files.get(path + META_SUFFIX);
      return metaBlob ? (JSON.parse(await metaBlob.text()) as Partial<Meta>) : {};
    } catch {
      return {};
    }
  };

  const get = async (projectId: string, assetId: string): Promise<AssetRecord | null> => {
    const path = pathOf(projectId, assetId);
    const [blob, meta] = await Promise.all([files.get(path), readMeta(path)]);
    if (!blob) return null;
    return {
      id: assetId,
      projectId,
      mimeType: meta.mimeType ?? (blob.type || 'application/octet-stream'),
      blob,
      fileName: meta.fileName,
      width: meta.width,
      height: meta.height,
      createdAt: meta.createdAt ?? 0,
    };
  };

  const assetIdsOf = async (projectId: string): Promise<string[]> =>
    (await files.list(folder(projectId)))
      .filter((path) => !path.endsWith(META_SUFFIX))
      .map((path) => decodeURIComponent(path.slice(path.lastIndexOf('/') + 1)));

  return {
    async put(asset) {
      const blob = asset.blob ?? (asset.dataUrl ? dataUrlToBlob(asset.dataUrl).blob : null);
      if (!blob) throw new Error(`Asset ${asset.id} has neither blob nor dataUrl`);
      const path = pathOf(asset.projectId, asset.id);
      const meta: Meta = { mimeType: asset.mimeType, fileName: asset.fileName, width: asset.width, height: asset.height, createdAt: asset.createdAt };
      await files.put(path, blob.type === asset.mimeType ? blob : new Blob([blob], { type: asset.mimeType }));
      await files.put(path + META_SUFFIX, new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    },
    get,
    async list(projectId) {
      const found = await Promise.all((await assetIdsOf(projectId)).map((id) => get(projectId, id)));
      return found.filter((a): a is AssetRecord => a !== null);
    },
    async remove(projectId, assetId) {
      const path = pathOf(projectId, assetId);
      await files.remove([path, path + META_SUFFIX]);
    },
    async projectIds() {
      const me = owner();
      const found = new Set<string>();
      for (const path of await files.list(`${me}/`)) {
        const projectSegment = path.slice(me.length + 1).split('/')[0];
        if (projectSegment) found.add(decodeURIComponent(projectSegment));
      }
      return [...found];
    },
    async describe(projectId) {
      return Promise.all(
        (await assetIdsOf(projectId)).map(async (id) => {
          const meta = await readMeta(pathOf(projectId, id));
          return { id, createdAt: typeof meta.createdAt === 'number' ? meta.createdAt : null };
        })
      );
    },
    async removeProject(projectId) {
      const paths = await files.list(folder(projectId));
      if (paths.length > 0) await files.remove(paths);
    },
  };
}

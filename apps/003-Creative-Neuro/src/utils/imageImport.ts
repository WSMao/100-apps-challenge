/**
 * Image Asset Import & Runtime Preview URL Resolution Utilities
 * Path: src/utils/imageImport.ts
 */
import type { Point } from '../types/index.ts';
import type { ProjectStore } from '../store/slices/types.ts';
import {
  db,
  CreativeNeuroDB,
  saveAsset,
  getAsset,
  assetToDataUrl,
  openProjectId,
} from '../db/index.ts';
import { messages } from '../i18n/index.ts';

const previewUrlCache = new Map<string, string>();

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.bmp',
  '.avif',
]);

export function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  const lower = file.name.toLowerCase();
  for (const ext of IMAGE_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export function isImageUrlCandidate(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  );
}

export function cacheAssetPreviewUrl(assetId: string, url: string): void {
  previewUrlCache.set(assetId, url);
}

export async function resolveAssetPreviewUrl(
  assetId: string,
  database: CreativeNeuroDB = db,
  projectId: string = openProjectId()
): Promise<string | null> {
  const cached = previewUrlCache.get(assetId);
  if (cached) return cached;

  const asset = await getAsset(assetId, projectId, database);
  if (!asset) return null;

  let url: string;
  if (asset.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    url = URL.createObjectURL(asset.blob);
  } else {
    url = await assetToDataUrl(asset);
  }
  previewUrlCache.set(assetId, url);
  return url;
}

export async function measureImageBlobDimensions(
  blob: Blob
): Promise<{ width: number; height: number }> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return { width: 240, height: 180 };
  }
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { width: 240, height: 180 };
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve({
          width: img.naturalWidth || 240,
          height: img.naturalHeight || 180,
        });
      };
      img.onerror = () => resolve({ width: 240, height: 180 });
      img.src = objectUrl;
    });
    return dims;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/** The size an imported image gets on the canvas: its natural size, scaled down to fit `maxDim`. */
export function fitWithinMaxDimension(
  naturalWidth: number,
  naturalHeight: number,
  maxDim: number = 360
): { width: number; height: number } {
  if (naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: 240, height: 180 };
  }
  const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
  return {
    width: Math.max(60, Math.round(naturalWidth * scale)),
    height: Math.max(60, Math.round(naturalHeight * scale)),
  };
}

/**
 * The displayable URL of an Image object's data, for Page and MindMap Images alike: the stored asset when
 * `assetId` resolves, otherwise `src` (an external URL), otherwise `null`.
 */
export async function resolveImageSource(
  data: { assetId?: string; src?: string },
  database: CreativeNeuroDB = db,
  projectId: string = openProjectId()
): Promise<string | null> {
  if (data.assetId) {
    try {
      const url = await resolveAssetPreviewUrl(data.assetId, database, projectId);
      if (url) return url;
    } catch {
      // an unreadable asset falls through to `src`
    }
  }
  return data.src || null;
}

export interface ImportedImageFile {
  assetId: string;
  fileName: string;
  /** The Image object's label: the file name, `Image` when the file has none. */
  label: string;
  naturalWidth: number;
  naturalHeight: number;
  /** Object URL already cached for the asset (null where object URLs do not exist). */
  previewUrl: string | null;
}

/**
 * Stores an image File as an asset of `projectId` and caches its preview URL. The one implementation behind
 * every upload (Page Image, MindMap Image, drop / toolbar import); each caller decides how to size its object.
 */
export async function importImageFile(
  file: File,
  projectId: string,
  database: CreativeNeuroDB = db,
  /** The natural size when the caller already knows it (e.g. read from a generated image's header, #292). */
  knownSize?: { width: number; height: number }
): Promise<ImportedImageFile> {
  const assetId = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const { width: naturalWidth, height: naturalHeight } = knownSize ?? (await measureImageBlobDimensions(file));
  await saveAsset(
    {
      id: assetId,
      projectId,
      mimeType: file.type || 'image/png',
      blob: file,
      fileName: file.name,
      width: naturalWidth,
      height: naturalHeight,
      createdAt: Date.now(),
    },
    database
  );
  let previewUrl: string | null = null;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    previewUrl = URL.createObjectURL(file);
    cacheAssetPreviewUrl(assetId, previewUrl);
  }
  return { assetId, fileName: file.name, label: file.name || 'Image', naturalWidth, naturalHeight, previewUrl };
}

export async function importImageFileAsNode(
  file: File,
  position: Point,
  store: Pick<ProjectStore, 'project' | 'addNode' | 'setSelectedNodes'>,
  database: CreativeNeuroDB = db
): Promise<{ nodeId: string; assetId: string }> {
  const { assetId, label, naturalWidth, naturalHeight } = await importImageFile(file, store.project.id, database);
  const { width, height } = fitWithinMaxDimension(naturalWidth, naturalHeight);

  const nodeId = store.addNode({
    type: 'image',
    position,
    width,
    height,
    locked: false,
    data: {
      label,
      assetId,
      fileName: file.name,
      naturalWidth,
      naturalHeight,
      objectFit: 'contain',
      locked: false,
    },
  });

  store.setSelectedNodes([nodeId]);
  return { nodeId, assetId };
}

export function importImageUrlAsNode(
  url: string,
  position: Point,
  store: Pick<ProjectStore, 'addNode' | 'setSelectedNodes'>
): string {
  const trimmed = url.trim();
  const nodeId = store.addNode({
    type: 'image',
    position,
    width: 240,
    height: 180,
    locked: false,
    data: {
      label: messages().defaults.image,
      src: trimmed,
      objectFit: 'contain',
      locked: false,
    },
  });
  store.setSelectedNodes([nodeId]);
  return nodeId;
}

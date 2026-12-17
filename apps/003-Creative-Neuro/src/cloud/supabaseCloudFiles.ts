/**
 * Cloud files in a real Supabase Storage bucket (#321): the private bucket `project-assets` from
 * supabase/migrations. With the other Supabase adapters this is the only code that talks to Supabase
 * (ADR-0011). Runs as the signed-in user with the publishable key; the bucket policies allow a user
 * only paths that start with their own id. No secret key is used.
 */
import type { CloudFiles } from './cloudAssets.ts';

export const ASSET_BUCKET = 'project-assets';

interface StorageResult<T> {
  data: T | null;
  error: { message: string; status?: number; statusCode?: string | number; error?: string } | null;
}

/** The part of the Supabase Storage client this adapter uses. */
export interface SupabaseStorageBucket {
  upload(path: string, body: Blob, options: { upsert: boolean; contentType?: string }): PromiseLike<StorageResult<unknown>>;
  download(path: string): PromiseLike<StorageResult<Blob>>;
  list(path: string, options?: { limit?: number; offset?: number }): PromiseLike<StorageResult<Array<{ name: string }>>>;
  remove(paths: string[]): PromiseLike<StorageResult<unknown>>;
}

export interface SupabaseStorageClient {
  storage: { from(bucket: string): SupabaseStorageBucket };
}

const PAGE = 100;

/**
 * Whether a download error means "there is no such file". Supabase Storage answers a missing object with
 * HTTP 400 and the body {"statusCode":"404","error":"not_found","message":"Object not found"}, and other versions
 * use 404 or other wording, so status, status code, error code and message are all read. A missing BUCKET is a
 * setup mistake and stays an error.
 */
const isNotFound = (error: NonNullable<StorageResult<unknown>['error']>) => {
  if (/bucket/i.test(error.message)) return false;
  return (
    String(error.statusCode) === '404' ||
    error.status === 404 ||
    error.error === 'not_found' ||
    /not[ _-]?found|no such (object|file)|does not exist/i.test(error.message)
  );
};

export function createSupabaseCloudFiles(client: SupabaseStorageClient): CloudFiles {
  const bucket = () => client.storage.from(ASSET_BUCKET);
  return {
    async put(path, blob) {
      const { error } = await bucket().upload(path, blob, { upsert: true, contentType: blob.type || undefined });
      if (error) throw new Error(error.message);
    },
    async get(path) {
      const { data, error } = await bucket().download(path);
      if (error) {
        if (isNotFound(error)) return null;
        throw new Error(error.message);
      }
      return data;
    },
    async list(prefix) {
      const folder = prefix.replace(/\/$/, '');
      const names: string[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await bucket().list(folder, { limit: PAGE, offset });
        if (error) throw new Error(error.message);
        names.push(...(data ?? []).map((entry) => `${folder}/${entry.name}`));
        if ((data?.length ?? 0) < PAGE) return names;
      }
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket().remove(paths);
      if (error) throw new Error(error.message);
    },
  };
}

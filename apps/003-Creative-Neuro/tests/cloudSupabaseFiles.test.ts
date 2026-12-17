/**
 * #321 — The Supabase Storage adapter of the cloud files, against a fake Supabase client (the system
 * boundary) shaped like supabase-js: a missing file reads as null however Storage words it, a real
 * storage error reaches the caller, and listing pages through a big folder.
 */
import { describe, it, expect } from 'vitest';
import { ASSET_BUCKET, createSupabaseCloudFiles, type SupabaseStorageClient } from '../src/cloud/supabaseCloudFiles.ts';

function fakeClient(options: { failWith?: string } = {}) {
  const objects = new Map<string, Blob>();
  const buckets: string[] = [];
  const err = (message: string, statusCode?: string) => ({ data: null, error: { message, statusCode } });
  const client: SupabaseStorageClient = {
    storage: {
      from(bucket) {
        buckets.push(bucket);
        return {
          async upload(path, body) {
            if (options.failWith) return err(options.failWith);
            objects.set(path, body);
            return { data: {}, error: null };
          },
          async download(path) {
            if (options.failWith) return err(options.failWith);
            const found = objects.get(path);
            return found ? { data: found, error: null } : err('Object not found', '404');
          },
          async list(folder, listOptions) {
            if (options.failWith) return err(options.failWith);
            const names = [...objects.keys()].filter((p) => p.startsWith(`${folder}/`)).map((p) => ({ name: p.slice(folder.length + 1) }));
            const offset = listOptions?.offset ?? 0;
            return { data: names.slice(offset, offset + (listOptions?.limit ?? 100)), error: null };
          },
          async remove(paths) {
            for (const path of paths) objects.delete(path);
            return { data: {}, error: null };
          },
        };
      },
    },
  };
  return { client, objects, buckets };
}

describe('#321 Supabase cloud files adapter', () => {
  it('writes, reads, lists and removes files in that bucket', async () => {
    const { client, buckets } = fakeClient();
    const files = createSupabaseCloudFiles(client);
    await files.put('u/p/a', new Blob(['x'], { type: 'image/png' }));
    expect((await files.get('u/p/a'))?.size).toBe(1);
    expect(await files.list('u/p/')).toEqual(['u/p/a']);
    await files.remove(['u/p/a']);
    expect(await files.get('u/p/a')).toBeNull();
    expect(new Set(buckets)).toEqual(new Set([ASSET_BUCKET]));
  });

  it('lists a folder bigger than one page', async () => {
    const { client, objects } = fakeClient();
    for (let i = 0; i < 230; i++) objects.set(`u/p/f${i}`, new Blob(['x']));
    expect(await createSupabaseCloudFiles(client).list('u/p/')).toHaveLength(230);
  });

  it('a storage error reaches the caller', async () => {
    const files = createSupabaseCloudFiles(fakeClient({ failWith: 'new row violates row-level security policy' }).client);
    await expect(files.put('u/p/a', new Blob(['x']))).rejects.toThrow(/row-level security/);
    await expect(files.get('u/p/a')).rejects.toThrow(/row-level security/);
  });

  it('writes in the private bucket', async () => {
    const { client, buckets } = fakeClient();
    await createSupabaseCloudFiles(client).put('u/p/a', new Blob(['x']));
    expect(buckets).toEqual([ASSET_BUCKET]);
  });

  // What supabase-js really returns for a missing object: Storage answers HTTP 400 with the body
  // {"statusCode":"404","error":"not_found","message":"Object not found"}, or other shapes in other versions.
  const missingShapes: Array<[string, Record<string, unknown>]> = [
    ['statusCode "404" with HTTP status 400', { message: 'Object not found', status: 400, statusCode: '404' }],
    ['HTTP status 404 only', { message: 'The resource was not found', status: 404 }],
    ['statusCode "400" and a not-found message', { message: 'Object not found', status: 400, statusCode: '400' }],
    ['error code not_found without statusCode', { message: 'Not Found', error: 'not_found' }],
    ['the raw JSON body as the message', { message: '{"statusCode":"404","error":"not_found","message":"Object not found"}', status: 400 }],
    ['error code only, reworded message', { message: 'The object is missing', error: 'not_found' }],
    ['numeric statusCode 404', { message: 'x', statusCode: 404 }],
  ];
  it.each(missingShapes)('reads a missing file as null: %s', async (_name, error) => {
    const client: SupabaseStorageClient = {
      storage: { from: () => ({ download: async () => ({ data: null, error } as never), upload: async () => ({ data: {}, error: null }), list: async () => ({ data: [], error: null }), remove: async () => ({ data: {}, error: null }) }) },
    };
    expect(await createSupabaseCloudFiles(client).get('u/p/a')).toBeNull();
  });

  it.each([
    ['a missing bucket is a misconfiguration, not a missing file', { message: 'Bucket not found', status: 400, statusCode: '404' }],
    ['a permission error', { message: 'new row violates row-level security policy', status: 403, statusCode: '403' }],
    ['a plain bad request', { message: 'Bad Request', status: 400, statusCode: '400' }],
  ])('does not hide %s', async (_name, error) => {
    const client: SupabaseStorageClient = {
      storage: { from: () => ({ download: async () => ({ data: null, error } as never), upload: async () => ({ data: {}, error: null }), list: async () => ({ data: [], error: null }), remove: async () => ({ data: {}, error: null }) }) },
    };
    await expect(createSupabaseCloudFiles(client).get('u/p/a')).rejects.toThrow();
  });
});

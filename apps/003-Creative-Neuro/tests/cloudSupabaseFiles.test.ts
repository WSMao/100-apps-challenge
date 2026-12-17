/**
 * #321 — The Supabase Storage adapter of the cloud files, against a fake Supabase client (the system
 * boundary): the private bucket name matches supabase/migrations, a missing file reads as null, a
 * storage error reaches the caller, and listing pages through a big folder.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
  it('uses the private bucket named in the migration', () => {
    const migrations = fileURLToPath(new URL('../supabase/migrations', import.meta.url));
    const sql = readdirSync(migrations).map((f) => readFileSync(`${migrations}/${f}`, 'utf8')).join('\n');
    expect(sql).toContain(`'${ASSET_BUCKET}'`);
    expect(sql).toContain("values ('project-assets', 'project-assets', false)");
    expect(sql).toContain("(storage.foldername(name))[1] = (select auth.uid())::text");
    expect(sql).not.toMatch(/to anon|to public/i);
  });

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
});

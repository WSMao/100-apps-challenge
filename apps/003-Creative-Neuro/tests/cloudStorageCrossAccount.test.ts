/**
 * #321 — Cross-account access to cloud images against a REAL test Supabase project: account A can
 * never read, list, overwrite or delete account B's images (bucket policies, #315 point 3).
 *
 * Runs only when these are set (shell or git-ignored .env.local); otherwise it is skipped:
 *   SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY,
 *   SUPABASE_TEST_USER_A_EMAIL, SUPABASE_TEST_USER_A_PASSWORD,
 *   SUPABASE_TEST_USER_B_EMAIL, SUPABASE_TEST_USER_B_PASSWORD
 * Apply supabase/migrations (including the project-assets bucket) to that project first. Never point
 * this at production.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { loadEnv } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { createCloudAssetStore } from '../src/cloud/cloudAssets.ts';
import { createSupabaseCloudFiles, type SupabaseStorageClient } from '../src/cloud/supabaseCloudFiles.ts';

const env = { ...loadEnv('test', process.cwd(), ''), ...process.env };
const NAMES = [
  'SUPABASE_TEST_URL',
  'SUPABASE_TEST_PUBLISHABLE_KEY',
  'SUPABASE_TEST_USER_A_EMAIL',
  'SUPABASE_TEST_USER_A_PASSWORD',
  'SUPABASE_TEST_USER_B_EMAIL',
  'SUPABASE_TEST_USER_B_PASSWORD',
] as const;
const missing = NAMES.filter((name) => !env[name]);

if (missing.length > 0) {
  console.info(`[cloudStorageCrossAccount] SKIPPED: no test Supabase project configured (missing ${missing.join(', ')}).`);
}

async function signedIn(email: string, password: string) {
  const client = createClient(env.SUPABASE_TEST_URL!, env.SUPABASE_TEST_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`Test sign-in failed for ${email}: ${error?.message}`);
  const files = createSupabaseCloudFiles(client as unknown as SupabaseStorageClient);
  return { id: data.user.id, files, store: createCloudAssetStore(files, () => data.user.id) };
}

describe.skipIf(missing.length > 0)('#321 cross-account access to cloud images on a real test Supabase project', () => {
  const projectId = `xacct-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const png = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
  const who = {} as { a: Awaited<ReturnType<typeof signedIn>>; b: Awaited<ReturnType<typeof signedIn>> };

  it('sets up two accounts and an image owned by B', async () => {
    who.a = await signedIn(env.SUPABASE_TEST_USER_A_EMAIL!, env.SUPABASE_TEST_USER_A_PASSWORD!);
    who.b = await signedIn(env.SUPABASE_TEST_USER_B_EMAIL!, env.SUPABASE_TEST_USER_B_PASSWORD!);
    await who.b.store.put({ id: 'img-1', projectId, mimeType: 'image/png', blob: png(), createdAt: 1 });
    expect((await who.b.store.get(projectId, 'img-1'))?.blob?.size).toBe(4);
  });

  it('A cannot read or list B’s image', async () => {
    const bPath = `${who.b.id}/${projectId}/img-1`;
    expect(await who.a.files.get(bPath)).toBeNull();
    expect(await who.a.files.list(`${who.b.id}/${projectId}/`)).toEqual([]);
  });

  it('A cannot write into B’s folder or overwrite B’s image', async () => {
    await expect(who.a.files.put(`${who.b.id}/${projectId}/img-1`, png())).rejects.toThrow();
    await expect(who.a.files.put(`${who.b.id}/${projectId}/planted`, png())).rejects.toThrow();
  });

  it('A cannot delete B’s image', async () => {
    await who.a.files.remove([`${who.b.id}/${projectId}/img-1`]);
    expect(await who.b.store.get(projectId, 'img-1')).not.toBeNull();
  });

  afterAll(async () => {
    await who.b?.store.removeProject(projectId);
  });
});

describe.runIf(missing.length > 0)('#321 cross-account access to cloud images (skipped)', () => {
  it.skip(`skipped: set ${NAMES.join(', ')} to run it against a test Supabase project`, () => {});
});

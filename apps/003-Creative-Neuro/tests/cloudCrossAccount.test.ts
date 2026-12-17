/**
 * #320 — Cross-account access against a REAL test Supabase project: account A can never read,
 * overwrite or delete account B's cloud projects (Row Level Security, #315 point 3).
 *
 * Runs only when these are set (shell or git-ignored .env.local); otherwise it is skipped:
 *   SUPABASE_TEST_URL, SUPABASE_TEST_PUBLISHABLE_KEY,
 *   SUPABASE_TEST_USER_A_EMAIL, SUPABASE_TEST_USER_A_PASSWORD,
 *   SUPABASE_TEST_USER_B_EMAIL, SUPABASE_TEST_USER_B_PASSWORD
 * The two users are email+password accounts created in the TEST project (Google sign-in cannot be
 * automated). Apply supabase/migrations to that project first. Never point this at production.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { loadEnv } from 'vite';
import { createClient } from '@supabase/supabase-js';
import { createCloudProjectRepository } from '../src/cloud/cloudProjectRepository.ts';
import { createSupabaseCloudRows, type SupabaseDataClient } from '../src/cloud/supabaseCloudRows.ts';
import { createSeedProject } from '../src/store/seedData.ts';
import type { ProjectRecord } from '../src/types/projectRecord.ts';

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
  console.info(`[cloudCrossAccount] SKIPPED: no test Supabase project configured (missing ${missing.join(', ')}).`);
}

const record = (id: string, name: string): ProjectRecord => {
  const seed = createSeedProject();
  return { ...seed.project, id, name, boards: seed.boards, pages: seed.pages, nodes: seed.nodes, edges: seed.edges, location: { kind: 'cloud' } };
};

async function signedInRepository(email: string, password: string) {
  const client = createClient(env.SUPABASE_TEST_URL!, env.SUPABASE_TEST_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Test sign-in failed for ${email}: ${error.message}`);
  return createCloudProjectRepository(createSupabaseCloudRows(client as unknown as SupabaseDataClient));
}

describe.skipIf(missing.length > 0)('#320 cross-account access on a real test Supabase project', () => {
  const projectId = `xacct-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const repos = {} as { a: Awaited<ReturnType<typeof signedInRepository>>; b: Awaited<ReturnType<typeof signedInRepository>> };

  it('sets up two accounts and a project owned by B', async () => {
    repos.a = await signedInRepository(env.SUPABASE_TEST_USER_A_EMAIL!, env.SUPABASE_TEST_USER_A_PASSWORD!);
    repos.b = await signedInRepository(env.SUPABASE_TEST_USER_B_EMAIL!, env.SUPABASE_TEST_USER_B_PASSWORD!);
    await repos.b.save(record(projectId, 'B only'));
    expect((await repos.b.load(projectId))?.name).toBe('B only');
  });

  it('A cannot list or open B’s project', async () => {
    expect((await repos.a.list()).map((s) => s.id)).not.toContain(projectId);
    expect(await repos.a.load(projectId)).toBeNull();
  });

  it('A cannot overwrite B’s project', async () => {
    await expect(repos.a.save(record(projectId, 'Hijacked'))).rejects.toThrow();
    expect((await repos.b.load(projectId))?.name).toBe('B only');
  });

  it('A cannot delete B’s project', async () => {
    await repos.a.delete(projectId);
    expect(await repos.b.load(projectId)).not.toBeNull();
  });

  afterAll(async () => {
    await repos.b?.delete(projectId);
  });
});

describe.runIf(missing.length > 0)('#320 cross-account access (skipped)', () => {
  it.skip(`skipped: set ${NAMES.join(', ')} to run it against a test Supabase project`, () => {});
});

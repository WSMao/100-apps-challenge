import { describe, expect, it, vi } from 'vitest';
import { mcpToken, webSessionToken } from './helpers/mcpFakes';
import { handleDeleteAccount, type AccountBackend } from '../server/deleteAccount';

function fakeBackend() {
  const calls: string[] = [];
  const backend: AccountBackend = {
    deleteUserData: vi.fn(async (id: string) => void calls.push(`data:${id}`)),
    deleteAuthUser: vi.fn(async (id: string) => void calls.push(`auth:${id}`)),
  };
  return { backend, calls };
}
const resolveUser = async (token: string) => (token === 'token-a' ? 'user-a' : token === 'token-b' ? 'user-b' : null);
const post = (token?: string, body = '') =>
  new Request('https://app.test/api/account/delete', { method: 'POST', body, headers: token ? { authorization: `Bearer ${token}` } : {} });

describe('delete account server function', () => {
  it('deletes the data first and then the login of the user the token belongs to', async () => {
    const { backend, calls } = fakeBackend();
    const res = await handleDeleteAccount(post('token-a'), { resolveUser, backend });
    expect(res.status).toBe(200);
    expect(calls).toEqual(['data:user-a', 'auth:user-a']);
  });

  it('cannot be pointed at another user: ids in the body or URL are ignored', async () => {
    const { backend, calls } = fakeBackend();
    const request = new Request('https://app.test/api/account/delete?userId=user-b', {
      method: 'POST',
      body: JSON.stringify({ userId: 'user-b', id: 'user-b' }),
      headers: { authorization: 'Bearer token-a' },
    });
    await handleDeleteAccount(request, { resolveUser, backend });
    expect(calls).toEqual(['data:user-a', 'auth:user-a']);
  });

  it.each([undefined, 'unknown-token'])('refuses with 401 and deletes nothing for token %j', async (token) => {
    const { backend, calls } = fakeBackend();
    const res = await handleDeleteAccount(post(token), { resolveUser, backend });
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('refuses everything when there is no way to verify the caller or no backend', async () => {
    const { backend, calls } = fakeBackend();
    expect((await handleDeleteAccount(post('token-a'), { resolveUser: undefined, backend })).status).toBe(401);
    expect((await handleDeleteAccount(post('token-a'), { resolveUser, backend: undefined })).status).toBe(503);
    expect(calls).toEqual([]);
  });

  it('only accepts POST', async () => {
    const { backend, calls } = fakeBackend();
    const res = await handleDeleteAccount(new Request('https://app.test/api/account/delete', { headers: { authorization: 'Bearer token-a' } }), { resolveUser, backend });
    expect(res.status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('keeps the login when the data could not be deleted, so the user can try again', async () => {
    const { backend, calls } = fakeBackend();
    backend.deleteUserData = vi.fn(async () => {
      throw new Error('storage down');
    });
    const res = await handleDeleteAccount(post('token-a'), { resolveUser, backend });
    expect(res.status).toBe(500);
    expect(calls).toEqual([]);
  });

  it('answers 502 when the caller cannot be verified at all', async () => {
    const { backend, calls } = fakeBackend();
    const res = await handleDeleteAccount(post('token-a'), { resolveUser: async () => Promise.reject(new Error('down')), backend });
    expect(res.status).toBe(502);
    expect(calls).toEqual([]);
  });

  it('refuses a token issued to an MCP client (it carries client_id): an outside AI can never delete the account', async () => {
    const { backend, calls } = fakeBackend();
    const resolveAny = async () => 'user-a';
    const refused = await handleDeleteAccount(post(mcpToken('user-a')), { resolveUser: resolveAny, backend });
    expect(refused.status).toBe(403);
    expect(calls).toEqual([]);
    expect((await handleDeleteAccount(post(webSessionToken('user-a')), { resolveUser: resolveAny, backend })).status).toBe(200);
  });
});

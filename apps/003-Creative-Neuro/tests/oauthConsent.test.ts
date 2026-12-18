/**
 * #330 — the authorization consent page's logic: what happens when Supabase Auth sends the user to Neuro to approve or
 * deny an AI app. The Supabase side is a fake service; the browser navigation is a spy. No network.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createConsentController,
  createFakeOAuthConsent,
  createSupabaseOAuthConsent,
  readAuthorizationId,
  type OAuthConsentService,
} from '../src/auth/oauthConsent';

const details = {
  authorization_id: 'auth-1',
  redirect_uri: 'https://claude.example/callback',
  client: { id: 'client-1', name: 'Claude Desktop', uri: 'https://claude.example', logo_uri: '' },
  user: { id: 'u1', email: 'a@example.com' },
  scope: 'openid email profile',
};

describe('readAuthorizationId', () => {
  it('reads authorization_id from the query, whatever the path', () => {
    expect(readAuthorizationId('?authorization_id=abc-123')).toBe('abc-123');
    expect(readAuthorizationId('?project=p1&authorization_id=abc')).toBe('abc');
  });
  it('is null when there is none, so the normal app opens', () => {
    expect(readAuthorizationId('')).toBeNull();
    expect(readAuthorizationId('?project=p1')).toBeNull();
    expect(readAuthorizationId('?authorization_id=')).toBeNull();
  });
});

describe('consent controller', () => {
  it('shows who asks and what they may do, then approves and goes back to the AI app', async () => {
    const navigate = vi.fn();
    const approve = vi.fn(async () => 'https://claude.example/callback?code=xyz&state=s');
    const service: OAuthConsentService = {
      getDetails: async () => ({ kind: 'consent', request: { authorizationId: 'auth-1', clientName: 'Claude Desktop', redirectUri: 'https://claude.example/callback', scopes: ['openid', 'email'] } }),
      approve,
      deny: vi.fn(),
    };
    const controller = createConsentController({ authorizationId: 'auth-1', service, navigate });
    expect(controller.state.get().status).toBe('loading');
    await controller.load();
    expect(controller.state.get()).toMatchObject({ status: 'ready', request: { clientName: 'Claude Desktop', scopes: ['openid', 'email'] } });
    await controller.approve();
    expect(approve).toHaveBeenCalledWith('auth-1');
    expect(navigate).toHaveBeenCalledWith('https://claude.example/callback?code=xyz&state=s');
    expect(controller.state.get().status).toBe('redirecting');
  });

  it('denying goes back to the AI app with the refusal, and never approves', async () => {
    const navigate = vi.fn();
    const service = createFakeOAuthConsent();
    const approve = vi.spyOn(service, 'approve');
    const controller = createConsentController({ authorizationId: 'fake-auth-1', service, navigate });
    await controller.load();
    await controller.deny();
    expect(approve).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining('error=access_denied'));
  });

  it('goes straight back when the user already authorized this AI app', async () => {
    const navigate = vi.fn();
    const service: OAuthConsentService = {
      getDetails: async () => ({ kind: 'redirect', redirectUrl: 'https://claude.example/callback?code=again' }),
      approve: vi.fn(),
      deny: vi.fn(),
    };
    const controller = createConsentController({ authorizationId: 'auth-1', service, navigate });
    await controller.load();
    expect(navigate).toHaveBeenCalledWith('https://claude.example/callback?code=again');
    expect(controller.state.get().status).toBe('redirecting');
  });

  it('shows an error, and does not navigate, when the request is unknown or the service fails', async () => {
    const navigate = vi.fn();
    const service: OAuthConsentService = {
      getDetails: async () => {
        throw new Error('authorization request not found');
      },
      approve: vi.fn(),
      deny: vi.fn(),
    };
    const controller = createConsentController({ authorizationId: 'gone', service, navigate });
    await controller.load();
    expect(controller.state.get()).toMatchObject({ status: 'error', message: 'authorization request not found' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps the decision open for another try when approving fails', async () => {
    const navigate = vi.fn();
    let fail = true;
    const service: OAuthConsentService = {
      getDetails: async () => ({ kind: 'consent', request: { authorizationId: 'a', clientName: 'X', redirectUri: 'https://x.example/cb', scopes: [] } }),
      approve: async () => {
        if (fail) throw new Error('network down');
        return 'https://x.example/cb?code=1';
      },
      deny: vi.fn(),
    };
    const controller = createConsentController({ authorizationId: 'a', service, navigate });
    await controller.load();
    await controller.approve();
    expect(controller.state.get()).toMatchObject({ status: 'ready', error: 'network down' });
    fail = false;
    await controller.approve();
    expect(navigate).toHaveBeenCalledWith('https://x.example/cb?code=1');
  });
});

describe('Supabase consent adapter', () => {
  const client = (overrides: Record<string, unknown> = {}) => ({
    auth: {
      oauth: {
        getAuthorizationDetails: vi.fn(async () => ({ data: details, error: null })),
        approveAuthorization: vi.fn(async () => ({ data: { redirect_url: 'https://claude.example/callback?code=1' }, error: null })),
        denyAuthorization: vi.fn(async () => ({ data: { redirect_url: 'https://claude.example/callback?error=access_denied' }, error: null })),
        ...overrides,
      },
    },
  });

  it('maps the authorization details, splitting the scopes', async () => {
    const service = createSupabaseOAuthConsent(client());
    expect(await service.getDetails('auth-1')).toEqual({
      kind: 'consent',
      request: { authorizationId: 'auth-1', clientName: 'Claude Desktop', clientUri: 'https://claude.example', redirectUri: 'https://claude.example/callback', scopes: ['openid', 'email', 'profile'] },
    });
  });

  it('treats a response without authorization_id as "already authorized"', async () => {
    const service = createSupabaseOAuthConsent(client({ getAuthorizationDetails: async () => ({ data: { redirect_url: 'https://claude.example/callback?code=2' }, error: null }) }));
    expect(await service.getDetails('auth-1')).toEqual({ kind: 'redirect', redirectUrl: 'https://claude.example/callback?code=2' });
  });

  it('approves and denies without letting Supabase redirect the browser by itself', async () => {
    const supabase = client();
    const service = createSupabaseOAuthConsent(supabase);
    expect(await service.approve('auth-1')).toBe('https://claude.example/callback?code=1');
    expect(supabase.auth.oauth.approveAuthorization).toHaveBeenCalledWith('auth-1', { skipBrowserRedirect: true });
    expect(await service.deny('auth-1')).toContain('access_denied');
    expect(supabase.auth.oauth.denyAuthorization).toHaveBeenCalledWith('auth-1', { skipBrowserRedirect: true });
  });

  it('throws Supabase\'s message when it refuses', async () => {
    const service = createSupabaseOAuthConsent(client({ getAuthorizationDetails: async () => ({ data: null, error: { message: 'authorization expired' } }) }));
    await expect(service.getDetails('auth-1')).rejects.toThrow('authorization expired');
  });
});

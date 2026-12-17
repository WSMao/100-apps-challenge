/**
 * The authorization consent page's logic (#330, ADR-0011 "降低綁定" 2). An external AI app (Claude Desktop, ...) sends
 * the user to Supabase Auth's OAuth server, which sends them to Neuro with `?authorization_id=<id>`; Neuro shows who is
 * asking and lets the user approve or deny. Nothing outside `src/auth` calls Supabase's OAuth methods; the page only
 * uses `OAuthConsentService`. #333 (authorized apps: list and revoke) adds its own methods next to it.
 *
 * Pure module (no DOM, no `import.meta`): the browser wiring is `oauthConsentApp.ts`.
 */
import { observableValue, type ObservableValue } from '../utils/observableValue.ts';

export interface ConsentRequest {
  authorizationId: string;
  clientName: string;
  clientUri?: string;
  /** Where the user goes back to after deciding. Shown so they can see which app they are authorizing. */
  redirectUri: string;
  scopes: string[];
}

export type ConsentDetails =
  | { kind: 'consent'; request: ConsentRequest }
  /** The user already authorized this app: nothing to ask, go straight back. */
  | { kind: 'redirect'; redirectUrl: string };

export interface OAuthConsentService {
  /** Rejects (with Supabase's message) when the request is unknown, expired or not for this user. */
  getDetails(authorizationId: string): Promise<ConsentDetails>;
  /** Resolves to the URL of the AI app to go back to (with the authorization code). */
  approve(authorizationId: string): Promise<string>;
  /** Resolves to the URL of the AI app to go back to (with `error=access_denied`). */
  deny(authorizationId: string): Promise<string>;
  /** The external AIs the signed-in user authorized (#333). Only their own: Supabase scopes it to the session. */
  listGrants(): Promise<OAuthGrant[]>;
  /** Takes the authorization back: that AI has to be authorized again (#333). */
  revokeGrant(options: { clientId: string }): Promise<void>;
}

/** One external AI the user authorized (the shape Supabase's OAuth server returns). */
export interface OAuthGrant {
  client: { id: string; name: string; uri: string; logo_uri: string };
  scopes: string[];
  /** ISO time. */
  granted_at: string;
}

/** `?authorization_id=...`: the page is recognised by this query on ANY path (Supabase appends it to the configured consent path). */
export function readAuthorizationId(search: string): string | null {
  const id = new URLSearchParams(search).get('authorization_id');
  return id && id.trim() ? id : null;
}

export type ConsentState =
  | { status: 'loading' }
  | { status: 'ready'; request: ConsentRequest; busy: boolean; error?: string }
  | { status: 'redirecting' }
  | { status: 'error'; message: string };

export interface ConsentController {
  state: ObservableValue<ConsentState>;
  load(): Promise<void>;
  approve(): Promise<void>;
  deny(): Promise<void>;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createConsentController(deps: {
  authorizationId: string;
  service: OAuthConsentService;
  /** Leaves Neuro for the AI app (`window.location.assign`); a plain navigation, never a form post. */
  navigate: (url: string) => void;
}): ConsentController {
  const state = observableValue<ConsentState>({ status: 'loading' });
  const { authorizationId, service, navigate } = deps;

  const decide = async (choose: (id: string) => Promise<string>) => {
    const current = state.get();
    if (current.status !== 'ready' || current.busy) return;
    state.set({ ...current, busy: true, error: undefined });
    try {
      const url = await choose(authorizationId);
      state.set({ status: 'redirecting' });
      navigate(url);
    } catch (error) {
      state.set({ ...current, busy: false, error: messageOf(error) });
    }
  };

  return {
    state,
    async load() {
      try {
        const details = await service.getDetails(authorizationId);
        if (details.kind === 'redirect') {
          state.set({ status: 'redirecting' });
          navigate(details.redirectUrl);
        } else {
          state.set({ status: 'ready', request: details.request, busy: false });
        }
      } catch (error) {
        state.set({ status: 'error', message: messageOf(error) });
      }
    },
    approve: () => decide((id) => service.approve(id)),
    deny: () => decide((id) => service.deny(id)),
  };
}

// ---- Authorized apps (#333): the list in Settings, with revoke after confirmation ----

export type AuthorizedAppsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; grants: OAuthGrant[]; /** The app the user is being asked to confirm revoking. */ confirming: OAuthGrant | undefined; busy: boolean; error: string | undefined };

export interface AuthorizedAppsController {
  state: ObservableValue<AuthorizedAppsState>;
  load(): Promise<void>;
  requestRevoke(clientId: string): void;
  cancelRevoke(): void;
  confirmRevoke(): Promise<void>;
}

export function createAuthorizedAppsController(deps: { service: OAuthConsentService }): AuthorizedAppsController {
  const { service } = deps;
  const state = observableValue<AuthorizedAppsState>({ status: 'loading' });
  const ready = (current: AuthorizedAppsState & { status: 'ready' }, change: Partial<AuthorizedAppsState & { status: 'ready' }>) => state.set({ ...current, ...change });

  return {
    state,
    async load() {
      try {
        const grants = await service.listGrants();
        state.set({ status: 'ready', grants, confirming: undefined, busy: false, error: undefined });
      } catch (error) {
        state.set({ status: 'error', message: messageOf(error) });
      }
    },
    requestRevoke(clientId) {
      const current = state.get();
      if (current.status !== 'ready' || current.busy) return;
      const grant = current.grants.find((g) => g.client.id === clientId);
      if (grant) ready(current, { confirming: grant, error: undefined });
    },
    cancelRevoke() {
      const current = state.get();
      if (current.status === 'ready' && !current.busy) ready(current, { confirming: undefined });
    },
    async confirmRevoke() {
      const current = state.get();
      if (current.status !== 'ready' || current.busy || !current.confirming) return;
      const target = current.confirming;
      ready(current, { busy: true, error: undefined });
      try {
        await service.revokeGrant({ clientId: target.client.id });
        ready(current, { grants: current.grants.filter((g) => g.client.id !== target.client.id), confirming: undefined, busy: false });
      } catch (error) {
        ready(current, { busy: false, error: messageOf(error) });
      }
    },
  };
}

// ---- Supabase adapter ----

type Failure = { message: string } | null;

/** The part of the Supabase client this adapter uses (structural, so tests can fake it). */
export interface SupabaseOAuthClient {
  auth: {
    oauth: {
      getAuthorizationDetails(id: string): PromiseLike<{
        data: { authorization_id?: string; redirect_uri?: string; client?: { name: string; uri?: string }; scope?: string; redirect_url?: string } | null;
        error: Failure;
      }>;
      approveAuthorization(id: string, options: { skipBrowserRedirect: boolean }): PromiseLike<{ data: { redirect_url: string } | null; error: Failure }>;
      denyAuthorization(id: string, options: { skipBrowserRedirect: boolean }): PromiseLike<{ data: { redirect_url: string } | null; error: Failure }>;
      listGrants(): PromiseLike<{ data: OAuthGrant[] | null; error: Failure }>;
      revokeGrant(options: { clientId: string }): PromiseLike<{ data: unknown; error: Failure }>;
    };
  };
}

function redirectOf(result: { data: { redirect_url: string } | null; error: Failure }): string {
  if (result.error) throw new Error(result.error.message);
  if (!result.data?.redirect_url) throw new Error('Supabase did not say where to send you back.');
  return result.data.redirect_url;
}

export function createSupabaseOAuthConsent(client: SupabaseOAuthClient): OAuthConsentService {
  const oauth = client.auth.oauth;
  return {
    async getDetails(authorizationId) {
      const { data, error } = await oauth.getAuthorizationDetails(authorizationId);
      if (error) throw new Error(error.message);
      if (!data) throw new Error('Supabase did not return the authorization request.');
      // No `authorization_id` in the answer: the user already consented, and `redirect_url` is where to go.
      if (!data.authorization_id) {
        if (!data.redirect_url) throw new Error('Supabase did not return the authorization request.');
        return { kind: 'redirect', redirectUrl: data.redirect_url };
      }
      return {
        kind: 'consent',
        request: {
          authorizationId: data.authorization_id,
          clientName: data.client?.name ?? '',
          ...(data.client?.uri ? { clientUri: data.client.uri } : {}),
          redirectUri: data.redirect_uri ?? '',
          scopes: (data.scope ?? '').split(' ').filter(Boolean),
        },
      };
    },
    // We navigate ourselves (so the controller can show "going back" and tests can see the URL).
    async approve(authorizationId) {
      return redirectOf(await oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true }));
    },
    async deny(authorizationId) {
      return redirectOf(await oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true }));
    },
    async listGrants() {
      const { data, error } = await oauth.listGrants();
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    async revokeGrant({ clientId }) {
      const { error } = await oauth.revokeGrant({ clientId });
      if (error) throw new Error(error.message);
    },
  };
}

// ---- Fake (pnpm dev and the E2E build without Supabase) ----

/**
 * Who authorized which AI app, per user. Shared by the fake consent service and (in tests) the fake Supabase that the
 * MCP token check asks, so revoking in one stops the AI in the other.
 */
export interface FakeGrantStore {
  add(userId: string, grant: OAuthGrant): void;
  list(userId: string): OAuthGrant[];
  has(userId: string, clientId: string): boolean;
  revoke(userId: string, clientId: string): void;
}

export function createFakeGrantStore(): FakeGrantStore {
  const byUser = new Map<string, OAuthGrant[]>();
  const list = (userId: string) => byUser.get(userId) ?? [];
  return {
    add(userId, grant) {
      byUser.set(userId, [...list(userId).filter((g) => g.client.id !== grant.client.id), grant]);
    },
    list: (userId) => [...list(userId)],
    has: (userId, clientId) => list(userId).some((g) => g.client.id === clientId),
    revoke(userId, clientId) {
      byUser.set(userId, list(userId).filter((g) => g.client.id !== clientId));
    },
  };
}

/**
 * Knows `fake-auth-<anything>`; every other id is "not found". Its AI app calls itself "Fake MCP client".
 * `fake-auth-already-...` is an app the user authorized before: no question, straight back.
 * Approving records the app as authorized for `currentUserId()` in `store`.
 */
export function createFakeOAuthConsent(options: { store?: FakeGrantStore; currentUserId?: () => string } = {}): OAuthConsentService {
  const store = options.store ?? createFakeGrantStore();
  const currentUserId = options.currentUserId ?? (() => 'fake-user');
  const callback = 'https://client.example/callback';
  const known = (id: string) => {
    if (!id.startsWith('fake-auth-')) throw new Error('Authorization request not found or expired.');
  };
  return {
    async getDetails(authorizationId) {
      known(authorizationId);
      if (authorizationId.startsWith('fake-auth-already')) return { kind: 'redirect', redirectUrl: `${callback}?code=fake-code-again` };
      return {
        kind: 'consent',
        request: { authorizationId, clientName: 'Fake MCP client', clientUri: 'https://client.example', redirectUri: callback, scopes: ['openid', 'email', 'profile'] },
      };
    },
    async approve(authorizationId) {
      known(authorizationId);
      store.add(currentUserId(), {
        client: { id: 'fake-mcp-client', name: 'Fake MCP client', uri: 'https://client.example', logo_uri: '' },
        scopes: ['openid', 'email', 'profile'],
        granted_at: new Date().toISOString(),
      });
      return `${callback}?code=fake-code`;
    },
    async deny(authorizationId) {
      known(authorizationId);
      return `${callback}?error=access_denied`;
    },
    async listGrants() {
      return store.list(currentUserId());
    },
    async revokeGrant({ clientId }) {
      store.revoke(currentUserId(), clientId);
    },
  };
}

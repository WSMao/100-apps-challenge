/**
 * The app's consent service and navigation (#330): Supabase when configured; the fake in development and the E2E
 * build; unconfigured otherwise. Mirrors `getAuth()`.
 *
 * The E2E build has no Supabase and must not really leave the page, so in development and the E2E build only,
 * `localStorage['creative-neuro:oauth-record-redirect'] = '1'` makes the navigation back to the AI app write the address to
 * `localStorage['creative-neuro:oauth-redirected-to']` instead of going there (localStorage survives the reloads of
 * the sign-in, like the fake session).
 */
import { getSupabaseClient } from './index.ts';
import { createFakeGrantStore, createFakeOAuthConsent, createSupabaseOAuthConsent, type OAuthConsentService, type SupabaseOAuthClient } from './oauthConsent.ts';

export const OAUTH_RECORD_REDIRECT_KEY = 'creative-neuro:oauth-record-redirect';
export const OAUTH_REDIRECTED_TO_KEY = 'creative-neuro:oauth-redirected-to';

const isTestBuild = () => import.meta.env.DEV || import.meta.env.MODE === 'e2e';

function createService(): OAuthConsentService {
  const client = getSupabaseClient();
  if (client) return createSupabaseOAuthConsent(client as unknown as SupabaseOAuthClient);
  if (isTestBuild()) {
    // Two AI apps the fake account authorized earlier, so Settings has something to list and revoke (#333).
    const store = createFakeGrantStore();
    const grant = (id: string, name: string, grantedAt: string) => ({ client: { id, name, uri: `https://${id}.example`, logo_uri: '' }, scopes: ['openid', 'email', 'profile'], granted_at: grantedAt });
    store.add('fake-user', grant('fake-claude-desktop', 'Claude Desktop', '2026-12-01T10:30:00Z'));
    store.add('fake-user', grant('fake-notes-ai', 'Notes AI', '2026-12-10T08:15:00Z'));
    return createFakeOAuthConsent({ store });
  }
  const refuse = () => Promise.reject(new Error('Authorization is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.'));
  return { getDetails: refuse, approve: refuse, deny: refuse, listGrants: refuse, revokeGrant: refuse };
}

let service: OAuthConsentService | null = null;

/** The one consent service of the app. */
export function getOAuthConsent(): OAuthConsentService {
  return (service ??= createService());
}

/** Leaves Neuro for the AI app's address (a plain navigation: `form-action 'self'` and `connect-src` do not apply). */
export function navigateToClient(url: string): void {
  if (isTestBuild() && window.localStorage.getItem(OAUTH_RECORD_REDIRECT_KEY) === '1') {
    window.localStorage.setItem(OAUTH_REDIRECTED_TO_KEY, url);
    return;
  }
  window.location.assign(url);
}

/**
 * Who may call `/mcp` (#330). Supabase Auth is the OAuth authorization server; this is the resource server side.
 *
 * Supabase issues an MCP client a normal Supabase access token (a JWT with `aud: authenticated`), and does not
 * support RFC 8707 resource indicators, so the token cannot say "issued for this MCP server". We compensate:
 *  1. The user is resolved with Supabase on EVERY request (`GET /auth/v1/user`): the signature, the expiry and the
 *     live session are checked there, so a revoked grant (its sessions are deleted) stops working immediately.
 *  2. The token must carry a `client_id` claim. Only tokens issued to an OAuth client have it; the web app's own
 *     sign-in token does not, so a token meant for the web app is never accepted here (no confused deputy).
 * The claims are read from the token's payload only after Supabase has accepted the very same token.
 */
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { UserResolver } from './aiProxyAuth';

/** Who made a verified request; the part of `AuthInfo.extra` the tools read through `principalOf`. */
export interface McpPrincipal {
  userId: string;
  clientId: string;
}

const invalid = (message: string) => new OAuthError(OAuthErrorCode.InvalidToken, message);

function claimsOf(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Thrown when Supabase cannot be asked; the caller answers 503, not "your authorization expired". */
export class McpAuthUnavailableError extends Error {}

export function createMcpTokenVerifier(resolveUser: UserResolver, now: () => number = Date.now): OAuthTokenVerifier {
  return {
    async verifyAccessToken(token): Promise<AuthInfo> {
      const claims = claimsOf(token);
      if (!claims) throw invalid('The access token is not a valid token.');
      const expiresAt = typeof claims.exp === 'number' ? claims.exp : undefined;
      if (expiresAt === undefined || expiresAt * 1000 <= now()) throw invalid('The authorization has expired.');
      const clientId = typeof claims.client_id === 'string' ? claims.client_id : '';
      if (!clientId) throw invalid('This token was not issued to an MCP client. Authorize the MCP client with your Neuro account.');
      let userId: string | null;
      try {
        userId = await resolveUser(token);
      } catch (error) {
        throw new McpAuthUnavailableError(error instanceof Error ? error.message : String(error));
      }
      if (!userId) throw invalid('The authorization is invalid, expired or was revoked. Authorize the MCP client again.');
      const scope = typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : [];
      const principal: McpPrincipal = { userId, clientId };
      return { token, clientId, scopes: scope, expiresAt, extra: { ...principal } };
    },
  };
}

export function principalOf(authInfo: AuthInfo | undefined): McpPrincipal {
  const extra = authInfo?.extra as Partial<McpPrincipal> | undefined;
  if (!extra?.userId || !extra.clientId) throw new Error('An MCP request reached a tool without a verified user.');
  return { userId: extra.userId, clientId: extra.clientId };
}

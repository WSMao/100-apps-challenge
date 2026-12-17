/**
 * The claims in a Supabase access token (a JWT). Read only AFTER Supabase has accepted the very same token (or when the
 * answer is a refusal anyway): this never decides that a token is genuine.
 */
export function claimsOf(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return claims && typeof claims === 'object' && !Array.isArray(claims) ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * True for a token Supabase's OAuth server issued to an MCP client (an outside AI app): it carries a `client_id` claim, the
 * web app's own sign-in token does not. Such a token may use the MCP tools, but not irreversible or costly paths
 * (deleting the account, the AI proxy, and in the database: deleting projects and images, see ADR-0013).
 */
export function isMcpClientToken(token: string): boolean {
  const clientId = claimsOf(token)?.client_id;
  return typeof clientId === 'string' && clientId.length > 0;
}

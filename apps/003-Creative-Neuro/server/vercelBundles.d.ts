// Types of the function bundles in server/dist/ (built by scripts/build-functions.mjs, #340; not in git).
declare module '*/server/dist/mcp.mjs' { const fn: { fetch(request: Request): Promise<Response> }; export default fn; }
declare module '*/server/dist/oauth-protected-resource.mjs' { const fn: { fetch(request: Request): Promise<Response> }; export default fn; }
declare module '*/server/dist/ai.mjs' { const fn: { fetch(request: Request): Promise<Response> }; export default fn; }
declare module '*/server/dist/account-delete.mjs' { const fn: { fetch(request: Request): Promise<Response> }; export default fn; }

// Bundle entry for the Vercel function /mcp (#340: scripts/build-functions.mjs → server/dist/mcp.mjs, re-exported by api/mcp.ts).
import { createMcpFunctionModule } from '../mcpFunction';

export default createMcpFunctionModule();

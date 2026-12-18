/**
 * The platform-independent core of the AI proxy `/api/ai` (see `src/ai/aiProxyContract.ts`).
 *
 * It adds the Gemini API Key on the server side and forwards the request. Thin shells wrap it:
 * the Vite dev server middleware (`server/viteAiProxyPlugin.ts`) and, later, a hosting
 * platform's serverless function (`handleAiRequest` takes a web `Request`).
 *
 * Every request, the status check included, must carry a valid sign-in token (`Authorization: Bearer ...`);
 * otherwise the answer is 401 `unauthorized` and Gemini is never called.
 *
 * `GET /api/ai/status` says whether a Key is configured, without calling Gemini or returning the Key.
 * The proxy keeps no content and logs nothing.
 */
import {
  AI_PROXY_METHODS,
  AI_PROXY_STATUS_ENDPOINT,
  type AiProxyErrorBody,
  type AiProxyErrorCode,
  type AiProxyRequest,
  type AiProxyStatus,
} from '../src/ai/aiProxyContract';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface AiProxyDeps {
  /** `GEMINI_API_KEY` from the server environment; empty or missing means "not configured". */
  apiKey: string | undefined;
  fetch: typeof fetch;
  /**
   * Says whether a bearer token belongs to a signed-in user (see `server/aiProxyAuth.ts`). Required in
   * practice: when missing, every request is refused.
   */
  verifyAccessToken: ((token: string) => Promise<boolean>) | undefined;
}

export interface AiProxyInput {
  method: string;
  /** The request path; `AI_PROXY_STATUS_ENDPOINT` is the status check. Default: the forwarding endpoint. */
  path?: string;
  bodyText: string;
  /** The request's `Authorization` header: `Bearer <access token>`. */
  authorization?: string | null;
}

export interface AiProxyOutput {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
}

const NO_KEY_MESSAGE =
  'The AI proxy has no Gemini API Key. Set GEMINI_API_KEY (no VITE_ prefix) in .env.local ' +
  'in the app folder, then restart the dev server. In production, set it as a secret on the hosting platform.';

function errorOutput(status: number, code: AiProxyErrorCode, message: string, upstreamStatus?: number): AiProxyOutput {
  const body: AiProxyErrorBody = { error: { code, message, ...(upstreamStatus === undefined ? {} : { upstreamStatus }) } };
  return { status, headers: { 'content-type': 'application/json' }, bodyText: JSON.stringify(body) };
}

const UNAUTHORIZED_MESSAGE = 'Sign in again: the AI proxy only serves signed-in requests.';

/** Null when the caller is signed in; otherwise the error answer to send (before anything else happens). */
async function rejectUnlessSignedIn(input: AiProxyInput, deps: AiProxyDeps): Promise<AiProxyOutput | null> {
  const token = /^Bearer\s+(\S+)\s*$/i.exec(input.authorization ?? '')?.[1];
  if (!token || !deps.verifyAccessToken) return errorOutput(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  try {
    if (await deps.verifyAccessToken(token)) return null;
  } catch {
    return errorOutput(502, 'upstream-unreachable', 'The AI proxy could not check your sign-in. Try again in a moment.');
  }
  return errorOutput(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
}

export async function proxyAiRequest(input: AiProxyInput, deps: AiProxyDeps): Promise<AiProxyOutput> {
  const rejected = await rejectUnlessSignedIn(input, deps);
  if (rejected) return rejected;
  if (input.path === AI_PROXY_STATUS_ENDPOINT) return statusOutput(input.method, deps);
  if (input.method !== 'POST') return errorOutput(405, 'bad-request', 'The AI proxy only accepts POST.');
  const request = parseRequest(input.bodyText);
  if (typeof request === 'string') return errorOutput(400, 'bad-request', request);
  const apiKey = deps.apiKey?.trim();
  if (!apiKey) return errorOutput(503, 'no-key', NO_KEY_MESSAGE);
  let upstream: Response;
  try {
    upstream = await deps.fetch(`${GEMINI_BASE_URL}/${request.model}:${request.method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(request.body),
    });
  } catch {
    return errorOutput(502, 'upstream-unreachable', 'The AI proxy could not reach Gemini. Check the network connection.');
  }
  if (!upstream.ok) return translateGeminiError(upstream.status, await upstream.text(), apiKey);
  return {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
    bodyText: await upstream.text(),
  };
}

/** Whether a Key is configured: no Gemini call, and only a boolean, never the Key. */
function statusOutput(method: string, deps: AiProxyDeps): AiProxyOutput {
  if (method !== 'GET') return errorOutput(405, 'bad-request', 'The AI proxy status check only accepts GET.');
  const status: AiProxyStatus = { configured: Boolean(deps.apiKey?.trim()) };
  return { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, bodyText: JSON.stringify(status) };
}

/** The same proxy for platforms that hand over a web `Request` (serverless functions). */
export async function handleAiRequest(request: Request, deps: AiProxyDeps): Promise<Response> {
  const path = new URL(request.url).pathname;
  const output = await proxyAiRequest({ method: request.method, path, bodyText: await request.text(), authorization: request.headers.get('authorization') }, deps);
  return new Response(output.bodyText, { status: output.status, headers: output.headers });
}

const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9.-]*$/i;

/** Returns the request, or a message saying what is wrong with it. */
function parseRequest(bodyText: string): AiProxyRequest | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    return 'The AI proxy expects a JSON body: { model, method, body }.';
  }
  if (typeof parsed !== 'object' || parsed === null) return 'The AI proxy expects a JSON object: { model, method, body }.';
  const { model, method, body } = parsed as Record<string, unknown>;
  if (typeof model !== 'string' || !MODEL_ID_PATTERN.test(model)) return 'The AI proxy needs a valid Gemini model ID in "model".';
  if (!(AI_PROXY_METHODS as readonly unknown[]).includes(method)) {
    return `The AI proxy only forwards these methods: ${AI_PROXY_METHODS.join(', ')}.`;
  }
  if (typeof body !== 'object' || body === null) return 'The AI proxy needs a Gemini request object in "body".';
  return { model, method: method as AiProxyRequest['method'], body };
}

interface GeminiErrorReply {
  error?: { message?: unknown; status?: unknown; details?: Array<{ reason?: unknown }> };
}

function parseGeminiError(bodyText: string): GeminiErrorReply['error'] {
  try {
    return (JSON.parse(bodyText) as GeminiErrorReply).error ?? {};
  } catch {
    return {};
  }
}

/** Turns a Gemini failure into a contract error. Gemini's own message is kept, minus the Key. */
function translateGeminiError(status: number, bodyText: string, apiKey: string): AiProxyOutput {
  const error = parseGeminiError(bodyText) ?? {};
  const reasons = (Array.isArray(error.details) ? error.details : []).map((detail) => detail?.reason);
  const geminiMessage = typeof error.message === 'string' ? error.message.split(apiKey).join('***') : '';
  const withDetail = (text: string) => (geminiMessage ? `${text} Gemini says: ${geminiMessage}` : text);

  if (reasons.includes('API_KEY_INVALID') || status === 401 || status === 403) {
    return errorOutput(502, 'invalid-key', withDetail('Gemini rejected GEMINI_API_KEY. Check the Key and restart the server.'), status);
  }
  if (status === 429) {
    return errorOutput(429, 'quota-exceeded', withDetail('The Gemini quota or rate limit is used up. Try again later.'), status);
  }
  if (status === 400) {
    return errorOutput(400, 'bad-request', withDetail('Gemini rejected the request.'), status);
  }
  return errorOutput(502, 'upstream-error', withDetail(`Gemini failed with HTTP ${status}.`), status);
}

/**
 * The only way the front end talks to the AI: POST to the AI proxy `/api/ai`.
 * The front end never sees the Gemini API Key or the Gemini URL (see `aiProxyContract.ts`).
 */
import {
  AI_PROXY_ENDPOINT,
  AI_PROXY_STATUS_ENDPOINT,
  type AiProxyStatus,
  type AiProxyErrorBody,
  type AiProxyErrorCode,
  type AiProxyRequest,
} from './aiProxyContract';
import { getAuth } from '../auth/index.ts';
import { isAbortError } from './isAbortError.ts';

/** A failure reported by (or about) the AI proxy. Show a message chosen by `code`. */
export class AiProxyError extends Error {
  readonly code: AiProxyErrorCode;
  readonly upstreamStatus?: number;

  constructor(code: AiProxyErrorCode, message: string, upstreamStatus?: number) {
    super(message);
    this.name = 'AiProxyError';
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

export interface RequestAiOptions {
  /** Replaces the network call (tests). Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Aborting rejects with the platform's `AbortError`, not an `AiProxyError`. */
  signal?: AbortSignal;
  /** Replaces the sign-in token lookup (tests). Defaults to the current user's token from the auth seam. */
  getAccessToken?: () => Promise<string | null>;
}

/** The `Authorization` header of the signed-in user; empty when signed out (the proxy then answers 401). */
async function authHeaders(options: RequestAiOptions): Promise<Record<string, string>> {
  const token = await (options.getAccessToken ?? (() => getAuth().getAccessToken()))();
  return token ? { authorization: `Bearer ${token}` } : {};
}

function isErrorBody(value: unknown): value is AiProxyErrorBody {
  const error = (value as AiProxyErrorBody | null)?.error;
  return typeof error?.code === 'string' && typeof error.message === 'string';
}

/**
 * Sends one request through the proxy and returns Gemini's response JSON as is.
 * Throws `AiProxyError` on any failure, except an abort.
 */
export async function requestAi(request: AiProxyRequest, options: RequestAiOptions = {}): Promise<unknown> {
  const doFetch = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(AI_PROXY_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await authHeaders(options)) },
      body: JSON.stringify(request),
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new AiProxyError('proxy-unreachable', `Could not reach the AI proxy at ${AI_PROXY_ENDPOINT}.`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbortError(error)) throw error;
    body = undefined;
  }
  if (response.ok && body !== undefined) return body;
  if (isErrorBody(body)) throw new AiProxyError(body.error.code, body.error.message, body.error.upstreamStatus);
  throw new AiProxyError(
    'proxy-unreachable',
    `The AI proxy at ${AI_PROXY_ENDPOINT} did not answer (HTTP ${response.status}). It runs with the dev server.`,
  );
}

/**
 * Asks the proxy whether a Gemini Key is configured (`GET /api/ai/status`; no Gemini call).
 * Throws `AiProxyError('proxy-unreachable')` when there is no proxy to ask; an abort passes through.
 */
export async function checkAiProxyStatus(options: RequestAiOptions = {}): Promise<AiProxyStatus> {
  const doFetch = options.fetch ?? fetch;
  let body: unknown;
  let ok = false;
  try {
    const response = await doFetch(AI_PROXY_STATUS_ENDPOINT, {
      method: 'GET',
      headers: await authHeaders(options),
      signal: options.signal,
    });
    body = await response.json().catch(() => undefined);
    ok = response.ok;
  } catch (error) {
    if (isAbortError(error)) throw error;
    body = undefined;
  }
  if (!ok && isErrorBody(body)) throw new AiProxyError(body.error.code, body.error.message, body.error.upstreamStatus);
  const configured = ok ? (body as Partial<AiProxyStatus> | undefined)?.configured : undefined;
  if (typeof configured === 'boolean') return { configured };
  throw new AiProxyError('proxy-unreachable', `Could not reach the AI proxy status check at ${AI_PROXY_STATUS_ENDPOINT}.`);
}

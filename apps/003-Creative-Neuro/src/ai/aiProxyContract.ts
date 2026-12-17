/**
 * The contract between the browser and the AI proxy `/api/ai`.
 *
 * The browser never holds the Gemini API Key and never knows the Gemini URL. It POSTs an
 * `AiProxyRequest` to `AI_PROXY_ENDPOINT`; the proxy adds the Key and forwards `body`
 * unchanged to Gemini's `models/{model}:{method}`.
 *
 * Responses:
 * - Success: HTTP 200 and Gemini's response JSON, passed through unchanged.
 * - Failure: a non-2xx status and an `AiProxyErrorBody`. Read `error.code`, not the status,
 *   to decide what to show; `error.message` is an English hint for developers and logs.
 *
 * Every request (the status check too) sends `Authorization: Bearer <access token>` of the signed-in user.
 *
 * Status check: `GET AI_PROXY_STATUS_ENDPOINT` answers `AiProxyStatus` (whether a Key is set).
 * It never calls Gemini and never returns the Key.
 */

export const AI_PROXY_ENDPOINT = '/api/ai';
export const AI_PROXY_STATUS_ENDPOINT = '/api/ai/status';

/** The answer of the status check. */
export interface AiProxyStatus {
  /** True when the server has a (non-blank) `GEMINI_API_KEY`. */
  configured: boolean;
}

/** The Gemini methods the proxy forwards. Chat and voice transcription both use `generateContent`. */
export const AI_PROXY_METHODS = ['generateContent'] as const;
export type AiProxyMethod = (typeof AI_PROXY_METHODS)[number];

export interface AiProxyRequest {
  /** Gemini model ID, e.g. `gemini-3.5-flash`. */
  model: string;
  method: AiProxyMethod;
  /** A Gemini request body (`contents`, `tools`, `systemInstruction`, ...), forwarded as is. */
  body: unknown;
}

/**
 * Every failure the front end can be told about.
 *
 * - `no-key`: the server has no `GEMINI_API_KEY`. Show how to set it (`.env.local`, restart the dev server).
 * - `invalid-key`: Gemini rejected the Key.
 * - `quota-exceeded`: Gemini's rate limit or quota is used up; try again later.
 * - `bad-request`: the request was malformed (by the front end, or Gemini rejected its content).
 * - `upstream-error`: Gemini failed for another reason (5xx, unknown model, ...).
 * - `upstream-unreachable`: the proxy could not reach Gemini.
 * - `unauthorized`: HTTP 401. The request carried no valid sign-in token (signed out, or the token expired);
 *   the user must sign in again. Gemini was not called.
 * - `proxy-unreachable`: client side only. The browser could not reach `/api/ai`, or got an answer
 *   that is not from the proxy (for example a static build served without a proxy).
 */
export type AiProxyErrorCode =
  | 'no-key'
  | 'invalid-key'
  | 'quota-exceeded'
  | 'bad-request'
  | 'upstream-error'
  | 'upstream-unreachable'
  | 'unauthorized'
  | 'proxy-unreachable';

export interface AiProxyErrorBody {
  error: {
    code: AiProxyErrorCode;
    message: string;
    /** Gemini's HTTP status, when the failure came from Gemini. */
    upstreamStatus?: number;
  };
}

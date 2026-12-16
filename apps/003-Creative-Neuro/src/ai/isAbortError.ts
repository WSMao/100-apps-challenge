/**
 * True when `error` is the platform's abort rejection (`AbortError`), i.e. the caller stopped the
 * request on purpose rather than it failing. Shared by the AI proxy client and the chat module.
 * Path: src/ai/isAbortError.ts
 */
export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

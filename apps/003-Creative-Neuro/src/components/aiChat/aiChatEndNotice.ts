/**
 * AI chat panel - what to tell the user about how a response ended (spec #249, #268).
 * Path: src/components/aiChat/aiChatEndNotice.ts
 *
 * Errors from the AI proxy are told apart by `AiProxyError.code`, never by HTTP status, and their
 * English developer `message` is never shown. No Key / proxy unreachable add the setup steps.
 */
import { AiProxyError } from '../../ai/aiProxyClient.ts';
import type { AiProxyErrorCode } from '../../ai/aiProxyContract.ts';
import { ChatModelResponseError, type ChatResponseEnd } from '../../ai/chat/index.ts';
import type { Messages } from '../../i18n/en.ts';

export interface AiChatEndNotice {
  /** `info`: the response ended early on purpose or by a limit; `error`: it failed. */
  tone: 'info' | 'error';
  text: string;
  /** How to set up the AI (`.env.local`), when the failure means it is not set up. */
  setup?: { title: string; steps: string[] };
}

/** Null when the response simply finished. */
export function aiChatEndNotice(end: ChatResponseEnd, m: Messages): AiChatEndNotice | null {
  switch (end.kind) {
    case 'done':
      return null;
    case 'step-limit':
      return { tone: 'info', text: m.aiChat.stepLimit(end.limit) };
    case 'stopped':
      return { tone: 'info', text: m.aiChat.stopped };
    case 'project-changed':
      return { tone: 'info', text: m.aiChat.projectChanged };
    case 'error':
      return errorNotice(end.error, m);
  }
}

function errorNotice(error: unknown, m: Messages): AiChatEndNotice {
  if (error instanceof ChatModelResponseError) return { tone: 'error', text: m.aiChat.errors.badResponse };
  if (!(error instanceof AiProxyError)) return { tone: 'error', text: m.aiChat.failed };
  return aiProxyErrorNotice(error.code, m);
}

/**
 * The one mapping from an AI proxy error `code` to what the user is told, shared by the chat,
 * voice input and the panel's setup check. No Key / proxy unreachable carry the full setup steps.
 */
export function aiProxyErrorNotice(code: AiProxyErrorCode, m: Messages): AiChatEndNotice {
  const e = m.aiChat.errors;
  const setup = { title: e.setupTitle, steps: e.setupSteps };
  const byCode: Record<AiProxyErrorCode, AiChatEndNotice> = {
    'no-key': { tone: 'error', text: e.noKey, setup },
    'proxy-unreachable': { tone: 'error', text: e.proxyUnreachable, setup },
    'invalid-key': { tone: 'error', text: e.invalidKey },
    'quota-exceeded': { tone: 'error', text: e.quotaExceeded },
    'bad-request': { tone: 'error', text: e.badRequest },
    'upstream-error': { tone: 'error', text: e.upstreamError },
    'upstream-unreachable': { tone: 'error', text: e.upstreamUnreachable },
    unauthorized: { tone: 'error', text: e.unauthorized },
  };
  return byCode[code] ?? { tone: 'error', text: m.aiChat.failed };
}

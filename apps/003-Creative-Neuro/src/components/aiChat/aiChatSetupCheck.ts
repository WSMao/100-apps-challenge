/**
 * AI chat panel - the setup check when the panel opens (spec #249 review, D1).
 * Path: src/components/aiChat/aiChatSetupCheck.ts
 *
 * Asks the AI proxy whether a Gemini Key is configured (`GET /api/ai/status`: no Gemini call, the
 * Key never leaves the server). Not configured → the no-Key notice; no proxy → the
 * proxy-unreachable notice; both with the `.env.local` setup steps. Never logs; an abort rejects.
 */
import { AiProxyError, checkAiProxyStatus, type RequestAiOptions } from '../../ai/aiProxyClient.ts';
import type { AiProxyErrorCode } from '../../ai/aiProxyContract.ts';
import type { Messages } from '../../i18n/en.ts';
import { aiProxyErrorNotice, type AiChatEndNotice } from './aiChatEndNotice.ts';

/** What keeps the AI from working, as an AI proxy error code; null when it is set up. */
export async function aiSetupProblem(options: RequestAiOptions = {}): Promise<AiProxyErrorCode | null> {
  try {
    const { configured } = await checkAiProxyStatus(options);
    return configured ? null : 'no-key';
  } catch (error) {
    if (error instanceof AiProxyError) return error.code;
    throw error;
  }
}

/** The notice the panel shows on open, or null when the AI is set up. */
export async function aiChatSetupCheck(options: RequestAiOptions, m: Messages): Promise<AiChatEndNotice | null> {
  const problem = await aiSetupProblem(options);
  return problem ? aiProxyErrorNotice(problem, m) : null;
}

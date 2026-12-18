/**
 * What the image dialogs tell the user when generating (or editing, #289) failed (#292).
 * Path: src/components/aiImage/aiImageErrorNotice.ts
 *
 * AI proxy errors use the same words as the chat (`aiProxyErrorNotice`, by `code`); a refusal or missing
 * image has its own message. The English developer `message` of an error is never shown.
 */
import { AiProxyError } from '../../ai/aiProxyClient.ts';
import { ImageRefusedError } from '../../ai/image/types.ts';
import { aiProxyErrorNotice, type AiChatEndNotice } from '../aiChat/aiChatEndNotice.ts';
import type { Messages } from '../../i18n/en.ts';

export function aiImageErrorNotice(error: unknown, m: Messages): AiChatEndNotice {
  if (error instanceof ImageRefusedError) return { tone: 'error', text: m.aiImage.errors.refused };
  if (error instanceof AiProxyError) return aiProxyErrorNotice(error.code, m);
  return { tone: 'error', text: m.aiImage.errors.failed };
}

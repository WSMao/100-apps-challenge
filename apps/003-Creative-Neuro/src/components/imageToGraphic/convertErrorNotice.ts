/**
 * What the Image overlay tells the user when converting failed (#305, spec #253). #308 widens the cases.
 * Path: src/components/imageToGraphic/convertErrorNotice.ts
 *
 * The English developer `message` of an error is never shown.
 */
import { NotADiagramError, UnreadableImageError } from '../../ai/recognition/types.ts';
import { ImageNotRasterizableError } from '../../imageToGraphic/prepareRecognitionImage.ts';
import { aiImageErrorNotice } from '../aiImage/aiImageErrorNotice.ts';
import type { AiChatEndNotice } from '../aiChat/aiChatEndNotice.ts';
import type { Messages } from '../../i18n/en.ts';

export function convertErrorNotice(error: unknown, m: Messages): AiChatEndNotice {
  if (error instanceof NotADiagramError) return { tone: 'error', text: m.aiImageConvert.errors.notADiagram };
  if (error instanceof ImageNotRasterizableError) return { tone: 'error', text: m.aiImageConvert.errors.svgUnreadable };
  if (error instanceof UnreadableImageError) return { tone: 'error', text: m.aiImageConvert.errors.unreadable };
  const notice = aiImageErrorNotice(error, m);
  // The generic image failure talks about generating; use the converting words for it.
  return notice.text === m.aiImage.errors.failed ? { tone: 'error', text: m.aiImageConvert.errors.failed } : notice;
}

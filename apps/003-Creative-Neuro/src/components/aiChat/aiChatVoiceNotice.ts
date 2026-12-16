/**
 * AI chat panel - what to tell the user after a voice input press went wrong (spec #249, #272).
 * Path: src/components/aiChat/aiChatVoiceNotice.ts
 *
 * Microphone problems are `info`; a failed transcription is an `error` whose cause comes from the
 * same code mapping as the chat (`aiProxyErrorNotice`), setup steps included.
 */
import type { VoiceNotice } from '../../ai/voice/index.ts';
import type { Messages } from '../../i18n/en.ts';
import { aiProxyErrorNotice, type AiChatEndNotice } from './aiChatEndNotice.ts';

export function aiChatVoiceNotice(notice: VoiceNotice, m: Messages): AiChatEndNotice {
  const t = m.aiChat.voice;
  switch (notice.kind) {
    case 'permission-denied':
      return { tone: 'info', text: t.permissionDenied };
    case 'no-microphone':
      return { tone: 'info', text: t.noMicrophone };
    case 'unsupported':
      return { tone: 'info', text: t.unsupported };
    case 'recording-failed':
      return { tone: 'info', text: t.recordingFailed };
    case 'too-short':
      return { tone: 'info', text: t.tooShort };
    case 'no-speech':
      return { tone: 'info', text: t.noSpeech };
    case 'not-sent':
      return { tone: 'info', text: t.notSent(notice.text) };
    case 'transcription-failed': {
      // The proxy's English developer message is never shown; the chat's text for the code is.
      if (!notice.code) return { tone: 'error', text: `${t.transcriptionFailed} ${t.tryAgain}` };
      const cause = aiProxyErrorNotice(notice.code, m);
      return { ...cause, text: `${t.transcriptionFailed} ${cause.text}` };
    }
  }
}

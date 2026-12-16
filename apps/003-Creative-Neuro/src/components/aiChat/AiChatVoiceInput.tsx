/**
 * AI chat panel - voice input (spec #249, #272): the hold-to-talk microphone button and the line
 * above the input that says what it is doing or what went wrong.
 * Path: src/components/aiChat/AiChatVoiceInput.tsx
 */
import React, { useEffect } from 'react';
import { Loader2, Mic } from 'lucide-react';
import type { AiProxyErrorCode } from '../../ai/aiProxyContract.ts';
import type { VoiceNotice } from '../../ai/voice/index.ts';
import { useMessages } from '../../i18n/index.ts';
import type { Messages } from '../../i18n/en.ts';
import { useObservable } from '../../utils/observableValue.ts';
import { getAppVoiceInput } from './appVoiceInput.ts';

const isHoldKey = (key: string) => key === ' ' || key === 'Enter';

/** Hold (pointer, or Space/Enter) to record; release to transcribe and send. */
export const AiChatVoiceButton: React.FC<{ disabled: boolean; isDark: boolean }> = ({ disabled, isDark }) => {
  const m = useMessages();
  const voice = getAppVoiceInput();
  const { phase } = useObservable(voice.state);
  const active = phase === 'starting' || phase === 'recording';
  const busy = phase === 'transcribing';

  // Closing the panel turns the microphone off and drops a transcription in progress.
  useEffect(() => () => voice.cancel(), [voice]);

  const label = active ? m.aiChat.voice.release : m.aiChat.voice.hold;
  return (
    <button
      type="button"
      disabled={(disabled || busy) && !active}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        void voice.press();
      }}
      onPointerUp={() => void voice.release()}
      onPointerCancel={() => void voice.release()}
      onKeyDown={(event) => {
        if (!isHoldKey(event.key)) return;
        event.preventDefault();
        if (!event.repeat) void voice.press();
      }}
      onKeyUp={(event) => {
        if (!isHoldKey(event.key)) return;
        event.preventDefault();
        void voice.release();
      }}
      onContextMenu={(event) => event.preventDefault()}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`p-1.5 rounded-md transition touch-none select-none disabled:opacity-40 enabled:cursor-pointer ${
        active
          ? 'bg-rose-600 text-white animate-pulse'
          : isDark
            ? 'text-slate-300 enabled:hover:bg-slate-800'
            : 'text-slate-600 enabled:hover:bg-slate-100'
      }`}
      data-testid="ai-chat-voice-btn"
      data-phase={phase}
    >
      <Mic className="w-4 h-4" />
    </button>
  );
};

/** What the voice input is doing, or what went wrong with the last press; nothing when idle. */
export const AiChatVoiceStatus: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const m = useMessages();
  const { phase, notice } = useObservable(getAppVoiceInput().state);

  if (phase !== 'idle') {
    const text = phase === 'starting' ? m.aiChat.voice.starting : phase === 'recording' ? m.aiChat.voice.recording : m.aiChat.voice.transcribing;
    return (
      <div
        role="status"
        className={`mb-1.5 flex items-center gap-1.5 text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}
        data-testid="ai-chat-voice-status"
      >
        {phase === 'transcribing' ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
        )}
        {text}
      </div>
    );
  }
  if (!notice) return null;
  return (
    <div
      role="alert"
      className={`mb-1.5 text-xs ${isDark ? 'text-amber-300' : 'text-amber-700'}`}
      data-testid="ai-chat-voice-notice"
      data-kind={notice.kind}
    >
      {noticeText(notice, m)}
    </div>
  );
};

function noticeText(notice: VoiceNotice, m: Messages): string {
  const t = m.aiChat.voice;
  switch (notice.kind) {
    case 'permission-denied':
      return t.permissionDenied;
    case 'no-microphone':
      return t.noMicrophone;
    case 'unsupported':
      return t.unsupported;
    case 'recording-failed':
      return t.recordingFailed;
    case 'too-short':
      return t.tooShort;
    case 'no-speech':
      return t.noSpeech;
    case 'transcription-failed': {
      // The same code-specific texts as a failed chat response (#268); the proxy's English message is never shown.
      const e = m.aiChat.errors;
      const byCode: Partial<Record<AiProxyErrorCode, string>> = {
        'no-key': `${e.noKey} ${e.setupSteps[1]}`,
        'proxy-unreachable': e.proxyUnreachable,
        'invalid-key': e.invalidKey,
        'quota-exceeded': e.quotaExceeded,
        'bad-request': e.badRequest,
        'upstream-error': e.upstreamError,
        'upstream-unreachable': e.upstreamUnreachable,
      };
      return `${t.transcriptionFailed} ${(notice.code && byCode[notice.code]) || t.tryAgain}`;
    }
  }
}

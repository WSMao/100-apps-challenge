/**
 * AI chat panel - the message input. Enter sends, Shift+Enter inserts a newline (and Enter while
 * an IME is composing confirms the composition instead of sending). While a response runs, the
 * send button becomes Stop (#268).
 * The microphone button (#272) records while held and sends the transcribed text; meanwhile typed
 * sending is disabled, so the transcript is never refused.
 * The text lives in the shared draft (#280), so "AI expand" can prefill it and focus the input.
 * Path: src/components/aiChat/AiChatComposer.tsx
 */
import React, { useEffect, useRef } from 'react';
import { SendHorizontal, Square } from 'lucide-react';
import { useMessages } from '../../i18n/index.ts';
import { useObservable } from '../../utils/observableValue.ts';
import { AiChatVoiceButton, AiChatVoiceStatus } from './AiChatVoiceInput.tsx';
import { getAppVoiceInput } from './appVoiceInput.ts';
import { aiChatDraft } from './aiChatDraft.ts';

export interface AiChatComposerProps {
  /** True while a response runs: typing is allowed, sending is not. */
  disabled: boolean;
  /** Sends the draft (`aiChatDraft`); the composer only says when. */
  onSend: () => void;
  /** Stops the running response; shown instead of Send while `disabled`. */
  onStop?: () => void;
  isDark: boolean;
}

export const AiChatComposer: React.FC<AiChatComposerProps> = ({ disabled, onSend, onStop, isDark }) => {
  const m = useMessages();
  const { text, focusRequest } = useObservable(aiChatDraft.state);
  const input = useRef<HTMLTextAreaElement>(null);
  // While the microphone records or transcribes, a typed send would start a response and the
  // transcript would then be refused: typed sending waits until the voice input is idle.
  const voiceBusy = useObservable(getAppVoiceInput().state).phase !== 'idle';
  const canSend = !disabled && !voiceBusy && text.trim().length > 0;

  // Focus on open, and whenever a prefill asks for it (#280), with the caret after the text.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollTop = el.scrollHeight;
  }, [focusRequest]);

  const send = () => {
    if (!canSend) return;
    onSend();
  };

  return (
    <div className={`shrink-0 border-t p-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
      <AiChatVoiceStatus isDark={isDark} />
      <div
        className={`flex items-end gap-2 rounded-lg border px-2 py-1.5 ${
          isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-white'
        }`}
      >
        <textarea
          ref={input}
          value={text}
          onChange={(event) => aiChatDraft.setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
          rows={3}
          aria-label={m.aiChat.inputLabel}
          placeholder={m.aiChat.inputPlaceholder}
          className={`flex-1 resize-none bg-transparent text-sm outline-none ${
            isDark ? 'placeholder:text-slate-500' : 'placeholder:text-slate-400'
          }`}
          data-testid="ai-chat-input"
        />
        <AiChatVoiceButton disabled={disabled} isDark={isDark} />
        {disabled && onStop ? (
          <button
            type="button"
            onClick={onStop}
            title={m.aiChat.stop}
            aria-label={m.aiChat.stop}
            className="p-1.5 rounded-md bg-rose-600 text-white transition hover:bg-rose-500 cursor-pointer"
            data-testid="ai-chat-stop-btn"
          >
            <Square className="w-4 h-4 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            title={m.aiChat.send}
            aria-label={m.aiChat.send}
            className="p-1.5 rounded-md bg-indigo-600 text-white transition enabled:hover:bg-indigo-500 enabled:cursor-pointer disabled:opacity-40"
            data-testid="ai-chat-send-btn"
          >
            <SendHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

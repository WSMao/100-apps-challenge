/**
 * AI chat panel - "Undo this response" (#270): one click undoes every change of one AI response.
 * Enabled only while the response's changes are still the newest Undo history; otherwise disabled
 * with the reason shown under it. Re-renders when the Undo history or the chat changes.
 * Path: src/components/aiChat/AiChatUndoResponseButton.tsx
 */
import React from 'react';
import { useStore } from 'zustand';
import { Undo2 } from 'lucide-react';
import { useMessages } from '../../i18n/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import type { ResponseUndoState } from '../../ai/chat/index.ts';
import type { Messages } from '../../i18n/en.ts';
import { useAppChatSession } from './appChatSession.ts';

export const AiChatUndoResponseButton: React.FC<{ messageId: string; isDark: boolean }> = ({ messageId, isDark }) => {
  const m = useMessages();
  const { session } = useAppChatSession(); // subscribes to the chat (running, undone)
  useStore(useProjectStore.temporal, (s) => s.pastStates); // and to the Undo history
  const undoState = session.responseUndoState(messageId);
  if (undoState === 'none') return null;

  const enabled = undoState === 'available';
  const reason = disabledReason(undoState, m);
  return (
    <div className="pt-1" data-testid="ai-chat-undo-response" data-state={undoState}>
      <button
        type="button"
        disabled={!enabled}
        onClick={() => session.undoResponse(messageId)}
        title={reason ?? m.aiChat.undoResponseTitle}
        aria-label={m.aiChat.undoResponse}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
          enabled
            ? isDark
              ? 'cursor-pointer text-indigo-300 hover:bg-slate-700'
              : 'cursor-pointer text-indigo-700 hover:bg-slate-200'
            : isDark
              ? 'cursor-not-allowed text-slate-500'
              : 'cursor-not-allowed text-slate-400'
        }`}
        data-testid="ai-chat-undo-response-btn"
      >
        <Undo2 className="w-3.5 h-3.5" />
        {undoState === 'undone' ? m.aiChat.undoResponseDone : m.aiChat.undoResponse}
      </button>
      {reason && undoState !== 'undone' && (
        <div className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`} data-testid="ai-chat-undo-response-reason">
          {reason}
        </div>
      )}
    </div>
  );
};

function disabledReason(state: ResponseUndoState, m: Messages): string | null {
  switch (state) {
    case 'running':
      return m.aiChat.undoResponseRunning;
    case 'superseded':
      return m.aiChat.undoResponseSuperseded;
    case 'undone':
      return m.aiChat.undoResponseDone;
    default:
      return null;
  }
}

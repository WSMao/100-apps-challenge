/**
 * AI chat panel - one AI response: its text, then how it ended when that needs saying
 * (step limit, stopped, failed). The change list (#269) and "undo this response" (#270) go here.
 * Path: src/components/aiChat/AiChatAssistantMessage.tsx
 */
import React from 'react';
import type { AssistantChatMessage, ChatResponseEnd } from '../../ai/chat/index.ts';
import { useMessages } from '../../i18n/index.ts';
import type { Messages } from '../../i18n/en.ts';
import { AiChatUndoResponseButton } from './AiChatUndoResponseButton.tsx';

export const AiChatAssistantMessage: React.FC<{ message: AssistantChatMessage; isDark: boolean }> = ({ message, isDark }) => {
  const m = useMessages();
  const notice = message.end ? endNotice(message.end, m) : null;
  const changed = message.batches.some((b) => b.historyEntry);
  if (!message.text && !notice && !changed) return null;

  return (
    <div className="flex justify-start" data-testid="ai-chat-message-assistant">
      <div
        className={`max-w-[90%] rounded-xl rounded-bl-sm px-3 py-2 space-y-1 ${
          isDark ? 'bg-slate-800 text-slate-100' : 'bg-slate-100 text-slate-800'
        }`}
        aria-label={m.aiChat.ai}
      >
        {message.text && <div className="whitespace-pre-wrap break-words">{message.text}</div>}
        {notice && (
          <div className={`text-xs ${isDark ? 'text-amber-300' : 'text-amber-700'}`} data-testid="ai-chat-end-notice">
            {notice}
          </div>
        )}
        {message.end && changed && <AiChatUndoResponseButton messageId={message.id} isDark={isDark} />}
      </div>
    </div>
  );
};

/** What to tell the user about how a response ended; null when it simply finished. */
function endNotice(end: ChatResponseEnd, m: Messages): string | null {
  switch (end.kind) {
    case 'done':
      return null;
    case 'step-limit':
      return m.aiChat.stepLimit(end.limit);
    case 'stopped':
      return m.aiChat.stopped;
    case 'project-changed':
      return m.aiChat.projectChanged;
    case 'error':
      return m.aiChat.failed;
  }
}

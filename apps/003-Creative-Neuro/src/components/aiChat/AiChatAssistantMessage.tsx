/**
 * AI chat panel - one AI response: its text, then how it ended when that needs saying
 * (step limit, stopped, failed). The change list (#269) and "undo this response" (#270) go here.
 * Path: src/components/aiChat/AiChatAssistantMessage.tsx
 */
import React, { useMemo } from 'react';
import type { AssistantChatMessage } from '../../ai/chat/index.ts';
import { useMessages } from '../../i18n/index.ts';
import { AiChatChangeList, changeReport } from './AiChatChangeList.tsx';
import { aiChatEndNotice, type AiChatEndNotice } from './aiChatEndNotice.ts';
import { AiChatUndoResponseButton } from './AiChatUndoResponseButton.tsx';

export const AiChatAssistantMessage: React.FC<{ message: AssistantChatMessage; isDark: boolean }> = ({ message, isDark }) => {
  const m = useMessages();
  const notice = message.end ? aiChatEndNotice(message.end, m) : null;
  const report = useMemo(() => changeReport(message.batches), [message.batches]);
  const changed = message.batches.some((b) => b.historyEntry);
  if (!message.text && !notice && !changed && !report.hasContent) return null;

  return (
    <div className="flex justify-start" data-testid="ai-chat-message-assistant">
      <div
        className={`max-w-[90%] rounded-xl rounded-bl-sm px-3 py-2 space-y-1 ${
          isDark ? 'bg-slate-800 text-slate-100' : 'bg-slate-100 text-slate-800'
        }`}
        aria-label={m.aiChat.ai}
      >
        {message.text && <div className="whitespace-pre-wrap break-words">{message.text}</div>}
        <AiChatChangeList report={report} isDark={isDark} />
        {notice && <EndNotice notice={notice} isDark={isDark} />}
        {message.end && changed && <AiChatUndoResponseButton messageId={message.id} isDark={isDark} />}
      </div>
    </div>
  );
};

/** How the response ended (#268): stopped / limit (info), or a failure with the setup steps when needed. */
const EndNotice: React.FC<{ notice: AiChatEndNotice; isDark: boolean }> = ({ notice, isDark }) => {
  const color =
    notice.tone === 'error' ? (isDark ? 'text-rose-300' : 'text-rose-700') : isDark ? 'text-amber-300' : 'text-amber-700';
  return (
    <div
      className={`text-xs space-y-1 ${color}`}
      role={notice.tone === 'error' ? 'alert' : undefined}
      data-testid="ai-chat-end-notice"
      data-tone={notice.tone}
    >
      <div>{notice.text}</div>
      {notice.setup && (
        <div className={isDark ? 'text-slate-300' : 'text-slate-600'} data-testid="ai-chat-setup-hint">
          <div>{notice.setup.title}</div>
          <ol className="list-decimal pl-4">
            {notice.setup.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
};

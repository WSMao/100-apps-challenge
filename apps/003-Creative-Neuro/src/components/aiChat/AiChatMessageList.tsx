/**
 * AI chat panel - the conversation, newest at the bottom, scrolled to the end as it grows.
 * Path: src/components/aiChat/AiChatMessageList.tsx
 */
import React, { useEffect, useRef } from 'react';
import type { ChatSessionState } from '../../ai/chat/index.ts';
import { useMessages } from '../../i18n/index.ts';
import { AiChatAssistantMessage } from './AiChatAssistantMessage.tsx';
import { AiChatStatusLine } from './AiChatStatusLine.tsx';

export const AiChatMessageList: React.FC<{ state: ChatSessionState; isDark: boolean }> = ({ state, isDark }) => {
  const m = useMessages();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' });
  }, [state]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3 text-sm" data-testid="ai-chat-messages">
      {state.messages.length === 0 && (
        <p className={isDark ? 'text-slate-400' : 'text-slate-500'}>{m.aiChat.empty}</p>
      )}
      {state.messages.map((message) =>
        message.role === 'user' ? (
          <div key={message.id} className="flex justify-end">
            <div
              className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm px-3 py-2 bg-indigo-600 text-white"
              aria-label={m.aiChat.you}
              data-testid="ai-chat-message-user"
            >
              {message.text}
            </div>
          </div>
        ) : (
          <AiChatAssistantMessage key={message.id} message={message} isDark={isDark} />
        ),
      )}
      {state.running && state.status && <AiChatStatusLine status={state.status} isDark={isDark} />}
      <div ref={end} />
    </div>
  );
};

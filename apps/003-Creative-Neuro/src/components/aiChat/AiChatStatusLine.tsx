/**
 * AI chat panel - what the running response is doing (thinking / editing the canvas).
 * Path: src/components/aiChat/AiChatStatusLine.tsx
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import type { ChatStatus } from '../../ai/chat/index.ts';
import { useMessages } from '../../i18n/index.ts';

export const AiChatStatusLine: React.FC<{ status: ChatStatus; isDark: boolean }> = ({ status, isDark }) => {
  const m = useMessages();
  return (
    <div
      className={`flex items-center gap-2 text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}
      role="status"
      data-testid="ai-chat-status"
    >
      <Loader2 className="w-3.5 h-3.5 animate-spin" />
      <span>{status === 'thinking' ? m.aiChat.thinking : m.aiChat.editing}</span>
    </div>
  );
};

/**
 * The AI chat panel (spec #249): a column beside the canvas (the canvas stays usable), with the
 * setup hint (checked on open), the messages and the input. Its parts live in their own files:
 * setup hint, message list, one AI message, status line, composer.
 * Path: src/components/aiChat/AiChatPanel.tsx
 */
import React from 'react';
import { MessageSquarePlus, Sparkles, X } from 'lucide-react';
import { useObservable } from '../../utils/observableValue.ts';
import { useMessages } from '../../i18n/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { aiChatPanelOpen } from './aiChatPanelState.ts';
import { useAppChatSession } from './appChatSession.ts';
import { AiChatMessageList } from './AiChatMessageList.tsx';
import { AiChatComposer } from './AiChatComposer.tsx';
import { AiChatSetupNotice } from './AiChatSetupNotice.tsx';
import { sendAiChatDraft } from './aiChatDraft.ts';

export const AiChatPanel: React.FC = () => {
  const open = useObservable(aiChatPanelOpen);
  if (!open) return null;
  return <OpenPanel />;
};

const OpenPanel: React.FC = () => {
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const { session, state } = useAppChatSession();

  return (
    <aside
      className={`w-[360px] shrink-0 flex flex-col border-l select-text ${
        isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-800'
      }`}
      aria-label={m.aiChat.title}
      data-testid="ai-chat-panel"
    >
      <div
        className={`h-11 shrink-0 px-3 flex items-center justify-between border-b ${
          isDark ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="w-4 h-4 text-indigo-400" />
          <span>{m.aiChat.title}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => session.newConversation()}
            disabled={state.messages.length === 0}
            title={m.aiChat.newConversationTitle}
            aria-label={m.aiChat.newConversation}
            className={`p-1 rounded-md transition cursor-pointer disabled:opacity-40 disabled:cursor-default ${
              isDark ? 'text-slate-400 enabled:hover:text-white enabled:hover:bg-slate-800' : 'text-slate-500 enabled:hover:text-slate-900 enabled:hover:bg-slate-100'
            }`}
            data-testid="ai-chat-new-conversation-btn"
          >
            <MessageSquarePlus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => aiChatPanelOpen.set(false)}
            title={m.aiChat.close}
            aria-label={m.aiChat.close}
            className={`p-1 rounded-md transition cursor-pointer ${
              isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
            data-testid="ai-chat-close-btn"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      <AiChatSetupNotice isDark={isDark} />
      <AiChatMessageList state={state} isDark={isDark} />
      <AiChatComposer
        disabled={state.running}
        onSend={() => sendAiChatDraft(session)}
        onStop={() => session.stop()}
        isDark={isDark}
      />
    </aside>
  );
};

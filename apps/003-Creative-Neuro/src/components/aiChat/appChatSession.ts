/**
 * The app's one AI chat session (spec #249): the real store, the injected-or-Gemini model and the
 * project's image Assets. Created on first use; lives in memory for this tab only.
 * Path: src/components/aiChat/appChatSession.ts
 */
import { getChatModel } from '../../ai/aiServices.ts';
import { createChatSession, type ChatSession, type ChatSessionState } from '../../ai/chat/index.ts';
import { loadProjectAssets } from '../../canvasTools/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { useObservable } from '../../utils/observableValue.ts';

let session: ChatSession | null = null;

export function getAppChatSession(): ChatSession {
  return (session ??= createChatSession({
    store: useProjectStore,
    getModel: getChatModel,
    loadAssets: (projectId) => loadProjectAssets(projectId),
  }));
}

export function useAppChatSession(): { session: ChatSession; state: ChatSessionState } {
  const current = getAppChatSession();
  return { session: current, state: useObservable(current.state) };
}

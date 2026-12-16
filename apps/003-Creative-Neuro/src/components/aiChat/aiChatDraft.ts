/**
 * AI chat panel - the unsent text of the input, shared so other parts of the app can prefill it
 * (#280: MindMap topic right-click "AI expand"). UI state only: never in project data.
 * Path: src/components/aiChat/aiChatDraft.ts
 *
 * Besides the text, the draft remembers which MindMap topics a prefilled request is about; when
 * it is sent, their context goes to the model with the message but never shows in the input or
 * the transcript.
 */
import { observableValue } from '../../utils/observableValue.ts';
import { messages } from '../../i18n/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import type { ChatSession } from '../../ai/chat/index.ts';
import { BRAINSTORM_DEFAULT_IDEAS, BRAINSTORM_DEFAULT_LEVELS } from '../../ai/chat/aiChatConfig.ts';
import { topicExpansionContext, topicText, type TopicExpansionTarget } from '../../ai/chat/topicExpansion.ts';
import { aiChatPanelOpen } from './aiChatPanelState.ts';

export interface AiChatDraftState {
  text: string;
  /** The topics the prefilled requests in `text` are about. */
  targets: TopicExpansionTarget[];
  /** Bumped when the input should take focus (with the caret at the end). */
  focusRequest: number;
}

const EMPTY: AiChatDraftState = { text: '', targets: [], focusRequest: 0 };
const state = observableValue<AiChatDraftState>(EMPTY);

export const aiChatDraft = {
  state,
  setText(text: string): void {
    state.set({ ...state.get(), text });
  },
  /** Forgets the text and the topics (keeps the focus counter, so a later request still focuses). */
  clear(): void {
    state.set({ ...EMPTY, focusRequest: state.get().focusRequest });
  },
};

/**
 * "AI expand" on a MindMap topic: opens the AI chat panel and appends a request to expand the
 * topic (in the interface language, with the brainstorm defaults) on a new line of the input,
 * then focuses the input. Nothing is sent.
 */
export function requestTopicExpansion(target: TopicExpansionTarget): void {
  const topic = topicText(useProjectStore.getState(), target);
  if (topic === undefined) return;
  const request = messages().aiChat.expandTopicRequest(topic, BRAINSTORM_DEFAULT_LEVELS, BRAINSTORM_DEFAULT_IDEAS);
  const current = state.get();
  const known = current.targets.some((t) => t.mindmapId === target.mindmapId && t.nodeId === target.nodeId);
  state.set({
    text: current.text.trim() ? `${current.text.replace(/\s+$/, '')}\n${request}` : request,
    targets: known ? current.targets : [...current.targets, target],
    focusRequest: current.focusRequest + 1,
  });
  aiChatPanelOpen.set(true);
}

/** Sends the draft through `session` with the context of its topics, then clears it. */
export function sendAiChatDraft(session: ChatSession): void {
  const { text, targets } = state.get();
  if (!text.trim()) return;
  const projectState = useProjectStore.getState();
  const context = targets
    .map((target) => topicExpansionContext(projectState, target))
    .filter((c): c is string => c !== null)
    .join('\n\n');
  aiChatDraft.clear();
  void session.send(text, context ? { context } : undefined);
}

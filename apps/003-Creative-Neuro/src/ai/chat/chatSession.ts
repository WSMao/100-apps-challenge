/**
 * AI chat - the conversation the panel shows (spec #249)
 * Path: src/ai/chat/chatSession.ts
 *
 * Holds the messages in memory only (never in project data) and runs one response at a time
 * through `runChatResponse`. The panel reads `state` and calls `send` / `stop`.
 */
import type { CanvasToolStore, ImageAssetLookup } from '../../canvasTools/index.ts';
import { observableValue, type ObservableValue } from '../../utils/observableValue.ts';
import { runChatResponse } from './runChatResponse.ts';
import {
  isNewestHistory,
  responseHistoryEntries,
  undoHistoryEntries,
  type ResponseUndoState,
} from './responseUndo.ts';
import type {
  ChatEvent,
  ChatModel,
  ChatResponseEnd,
  ChatStatus,
} from './types.ts';

export interface UserChatMessage {
  id: string;
  role: 'user';
  text: string;
}

/** One AI response, filled in while it runs. */
export interface AssistantChatMessage {
  id: string;
  role: 'assistant';
  /** The model's text so far (texts of several steps joined by blank lines). */
  text: string;
  /** Every tool batch the response ran, in order. */
  batches: Array<Extract<ChatEvent, { type: 'toolBatch' }>>;
  /** Set when the response is over. */
  end?: ChatResponseEnd;
  /** True once "Undo this response" (#270) undid it. */
  undone?: boolean;
}

export type ChatMessage = UserChatMessage | AssistantChatMessage;

export interface ChatSessionState {
  messages: ChatMessage[];
  /** True while a response runs. */
  running: boolean;
  /** What the running response is doing; null when idle. */
  status: ChatStatus | null;
}

export interface ChatSession {
  state: ObservableValue<ChatSessionState>;
  /** Sends a message and resolves when its response is over. Ignored while a response runs or when blank. */
  send(text: string): Promise<void>;
  /** Stops the running response (no-op when idle). */
  stop(): void;
  /** Whether "Undo this response" (#270) can undo the AI message `id` now (reads the live Undo history). */
  responseUndoState(id: string): ResponseUndoState;
  /** Undoes every change of the AI message `id` at once; false (nothing done) unless `available`. */
  undoResponse(id: string): boolean;
}

export interface ChatSessionOptions {
  store: CanvasToolStore;
  /** Asked at each send, so a model injected later (tests) is used. */
  getModel: () => ChatModel;
  loadAssets?: (projectId: string) => Promise<ImageAssetLookup>;
}

export function createChatSession({ store, getModel, loadAssets }: ChatSessionOptions): ChatSession {
  const state = observableValue<ChatSessionState>({ messages: [], running: false, status: null });
  let controller: AbortController | null = null;
  let nextId = 1;

  const update = (change: (current: ChatSessionState) => ChatSessionState) => state.set(change(state.get()));
  const findAnswer = (id: string) =>
    state.get().messages.find((m): m is AssistantChatMessage => m.id === id && m.role === 'assistant');
  const updateAnswer = (id: string, change: (answer: AssistantChatMessage) => AssistantChatMessage) =>
    update((s) => ({
      ...s,
      messages: s.messages.map((m) => (m.id === id && m.role === 'assistant' ? change(m) : m)),
    }));

  return {
    state,
    async send(raw) {
      const text = raw.trim();
      if (!text || state.get().running) return;
      const answerId = `m${nextId + 1}`;
      update((s) => ({
        running: true,
        status: 'thinking',
        messages: [
          ...s.messages,
          { id: `m${nextId}`, role: 'user', text },
          { id: answerId, role: 'assistant', text: '', batches: [] },
        ],
      }));
      nextId += 2;
      controller = new AbortController();

      const result = await runChatResponse({
        store,
        model: getModel(),
        userText: text,
        // Each message starts a fresh conversation for now; multi-turn memory (#267) passes `history`.
        signal: controller.signal,
        loadAssets,
        onEvent: (event) => {
          if (event.type === 'status') update((s) => ({ ...s, status: event.status }));
          else if (event.type === 'text') {
            updateAnswer(answerId, (a) => ({ ...a, text: a.text ? `${a.text}\n\n${event.text}` : event.text }));
          } else updateAnswer(answerId, (a) => ({ ...a, batches: [...a.batches, event] }));
        },
      });

      controller = null;
      updateAnswer(answerId, (a) => ({ ...a, end: result.end }));
      update((s) => ({ ...s, running: false, status: null }));
    },
    stop() {
      controller?.abort();
    },
    responseUndoState(id) {
      const answer = findAnswer(id);
      if (!answer) return 'none';
      if (answer.undone) return 'undone';
      const entries = responseHistoryEntries(answer.batches);
      if (entries.length === 0) return 'none';
      if (state.get().running) return 'running';
      return isNewestHistory(store, entries) ? 'available' : 'superseded';
    },
    undoResponse(id) {
      const answer = findAnswer(id);
      if (!answer || this.responseUndoState(id) !== 'available') return false;
      if (!undoHistoryEntries(store, responseHistoryEntries(answer.batches))) return false;
      updateAnswer(id, (a) => ({ ...a, undone: true }));
      return true;
    },
  };
}

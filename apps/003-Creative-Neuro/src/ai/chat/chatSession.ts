/**
 * AI chat - the conversation the panel shows (spec #249)
 * Path: src/ai/chat/chatSession.ts
 *
 * Holds the conversation in memory only (never in project data, so a reload forgets it) and runs
 * one response at a time through `runChatResponse`, passing the earlier turns as `history` so the
 * user can refine step by step. Opening another project, or `newConversation`, clears it.
 * The panel reads `state` and calls `send` / `stop` / `newConversation`; `dispose` ends a session.
 */
import type { ImageService } from '../image/types.ts';
import type { ImageRecognizer } from '../recognition/types.ts';
import type { CanvasToolStore, ImageAssetLookup, VisibleArea } from '../../canvasTools/index.ts';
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
  ConversationEntry,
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
  /**
   * Sends a message and resolves when its response is over. Ignored while a response runs or when blank.
   * `context` (#280) goes to the model with the message but is not shown in the conversation.
   */
  send(text: string, options?: { context?: string }): Promise<void>;
  /** Stops the running response (no-op when idle). */
  stop(): void;
  /** Forgets the conversation (messages and what the model has seen) and stops a running response. */
  newConversation(): void;
  /** Whether "Undo this response" (#270) can undo the AI message `id` now (reads the live Undo history). */
  responseUndoState(id: string): ResponseUndoState;
  /** Undoes every change of the AI message `id` at once; false (nothing done) unless `available`. */
  undoResponse(id: string): boolean;
  /** Stops a running response and stops following the store (project changes). Call when done with the session. */
  dispose(): void;
}

export interface ChatSessionOptions {
  store: CanvasToolStore;
  /** Asked at each send, so a model injected later (tests) is used. */
  getModel: () => ChatModel;
  loadAssets?: (projectId: string) => Promise<ImageAssetLookup>;
  /** What the user sees of the current Page, so new objects land there (#278; see `runChatResponse`). */
  getVisibleArea?: () => VisibleArea | undefined;
  /** Brings objects placed beside a full visible area into view. */
  revealObjects?: (ids: string[]) => void;
  /** The image service for the chat's `generate_image` tool (#287). */
  getImageService?: () => ImageService;
  /** The image recognizer for the chat's `convert_image_to_graphic` tool (#311). */
  getRecognizer?: () => ImageRecognizer;
}

export function createChatSession({ store, getModel, loadAssets, getVisibleArea, revealObjects, getImageService, getRecognizer }: ChatSessionOptions): ChatSession {
  const state = observableValue<ChatSessionState>({ messages: [], running: false, status: null });
  let controller: AbortController | null = null;
  let nextId = 1;
  /** What the model has seen of this conversation (earlier turns), oldest first. */
  let history: ConversationEntry[] = [];
  /** Replaced by `newConversation`, so a response of an earlier conversation can tell it is stale. */
  let conversation = {};

  const update = (change: (current: ChatSessionState) => ChatSessionState) => state.set(change(state.get()));
  const findAnswer = (id: string) =>
    state.get().messages.find((m): m is AssistantChatMessage => m.id === id && m.role === 'assistant');
  const updateAnswer = (id: string, change: (answer: AssistantChatMessage) => AssistantChatMessage) =>
    update((s) => ({
      ...s,
      messages: s.messages.map((m) => (m.id === id && m.role === 'assistant' ? change(m) : m)),
    }));

  const session: ChatSession = {
    state,
    async send(raw, options) {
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
      const ownConversation = conversation;
      const ownController = new AbortController();
      controller = ownController;

      const result = await runChatResponse({
        store,
        model: getModel(),
        userText: text,
        userContext: options?.context,
        history,
        signal: ownController.signal,
        loadAssets,
        getVisibleArea,
        revealObjects,
        getImageService,
        getRecognizer,
        onEvent: (event) => {
          if (conversation !== ownConversation) return;
          if (event.type === 'status') update((s) => ({ ...s, status: event.status }));
          else if (event.type === 'text') {
            updateAnswer(answerId, (a) => ({ ...a, text: a.text ? `${a.text}\n\n${event.text}` : event.text }));
          } else updateAnswer(answerId, (a) => ({ ...a, batches: [...a.batches, event] }));
        },
      });

      if (conversation !== ownConversation) return; // cleared meanwhile: forget this turn
      controller = null;
      history = [...history, ...result.added];
      updateAnswer(answerId, (a) => ({ ...a, end: result.end }));
      update((s) => ({ ...s, running: false, status: null }));
    },
    stop() {
      controller?.abort();
    },
    newConversation() {
      controller?.abort();
      controller = null;
      conversation = {};
      history = [];
      state.set({ messages: [], running: false, status: null });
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
      if (!answer || session.responseUndoState(id) !== 'available') return false;
      if (!undoHistoryEntries(store, responseHistoryEntries(answer.batches))) return false;
      updateAnswer(id, (a) => ({ ...a, undone: true }));
      return true;
    },
    dispose() {
      controller?.abort();
      unsubscribe();
    },
  };

  // The conversation belongs to the open project: opening another one starts a new conversation.
  // (Showing the same project again, e.g. after it was saved in another tab, keeps it.)
  const unsubscribe = store.subscribe((current, previous) => {
    if (current.project.id !== previous.project.id) session.newConversation();
  });
  return session;
}

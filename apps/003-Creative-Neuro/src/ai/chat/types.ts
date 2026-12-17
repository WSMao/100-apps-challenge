/**
 * AI chat - public types (spec #249)
 * Path: src/ai/chat/types.ts
 *
 * Provider-neutral: the chat module speaks these types; a `ChatModel` (only Gemini today,
 * `src/ai/gemini/geminiChatModel.ts`) converts them to and from its provider's format.
 */
import type {
  CanvasToolBatchResult,
  CanvasToolCall,
  CanvasToolDefinition,
  CanvasToolStore,
  PageSummary,
} from '../../canvasTools/index.ts';
import type { CanvasChanges } from './canvasChanges.ts';

/**
 * One entry of the store's Undo history (an item of `store.temporal.pastStates`). Compared by
 * identity to tell whether a batch's entry is still the newest history.
 */
export type UndoHistoryEntry = ReturnType<CanvasToolStore['temporal']['getState']>['pastStates'][number];

/** What the user typed (or said, once transcribed). */
export interface UserEntry {
  role: 'user';
  text: string;
  /** Context the app adds for the model only (#280, e.g. the MindMap topic to expand); never shown. */
  context?: string;
}

/** One model reply. `providerContent` is the provider's own copy, replayed as is when the provider needs it. */
export interface ModelEntry {
  role: 'model';
  text?: string;
  toolCalls: ChatToolCall[];
  providerContent?: unknown;
}

/** The results of one batch of tool calls, one entry per call in call order. */
export interface ToolResultsEntry {
  role: 'tool';
  results: ChatToolResult[];
}

/** The conversation as the model sees it, oldest first. */
export type ConversationEntry = UserEntry | ModelEntry | ToolResultsEntry;

/** A tool call; `id` is the provider's call id, when it gives one. */
export interface ChatToolCall extends CanvasToolCall {
  id?: string;
}

export interface ChatToolResult {
  id?: string;
  name: string;
  /** What the model is told about this call (a JSON object). */
  response: Record<string, unknown>;
}

/** One call to the model. */
export interface ChatModelRequest {
  /** The system prompt (`systemPrompt.ts`). */
  system: string;
  /** The current Page as read just before this call, selection included. Not part of the conversation. */
  canvas: PageSummary;
  conversation: ConversationEntry[];
  tools: readonly CanvasToolDefinition[];
}

/** The model's answer: tool calls to run, or (when `toolCalls` is empty) its final text. */
export interface ChatModelReply {
  text?: string;
  toolCalls: ChatToolCall[];
  /** See `ModelEntry.providerContent`. */
  providerContent?: unknown;
}

/** The injected model: the one place a provider plugs in. */
export interface ChatModel {
  /** Rejects with an `AbortError` when `signal` aborts; any other rejection is a model failure. */
  generate(request: ChatModelRequest, options?: { signal?: AbortSignal }): Promise<ChatModelReply>;
}

/** What the response is doing now. */
export type ChatStatus = 'thinking' | 'editing';

/** Reported while a response runs, in order. */
export type ChatEvent =
  | { type: 'status'; status: ChatStatus }
  /** Text from the model (also text that comes with tool calls). */
  | { type: 'text'; text: string }
  /** One batch of tool calls ran (one Undo step when `result.ok`; nothing changed otherwise). */
  | {
      type: 'toolBatch';
      calls: ChatToolCall[];
      result: CanvasToolBatchResult;
      /** What the batch changed on the canvas (empty when it failed and was rolled back). */
      changes: CanvasChanges;
      /**
       * The Undo entry this batch pushed (the store's `temporal.pastStates` item), compared by
       * identity to tell whether the batch is still the newest history. Absent when the batch
       * changed nothing or failed.
       */
      historyEntry?: UndoHistoryEntry;
    };

/** How a response ended. */
export type ChatResponseEnd =
  | { kind: 'done' }
  /** The model was called `limit` times and still wanted to run tools. */
  | { kind: 'step-limit'; limit: number }
  /** Stopped through the signal. */
  | { kind: 'stopped' }
  /** The open project changed while the response ran; nothing more was done. */
  | { kind: 'project-changed' }
  /** The model failed (network, AI proxy, Gemini). `error` is what it threw (often an `AiProxyError`). */
  | { kind: 'error'; error: unknown };

export interface ChatResponseResult {
  end: ChatResponseEnd;
  /** The entries this response added to the conversation (starting with the user's), for the next turn. */
  added: ConversationEntry[];
}

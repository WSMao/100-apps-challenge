/**
 * AI chat settings, in one place (spec #249).
 * Path: src/ai/chat/aiChatConfig.ts
 */

/** The Gemini model the chat uses (sent to the AI proxy as `model`). */
export const GEMINI_CHAT_MODEL_ID = 'gemini-3.5-flash';

/** The most times one response may call the model before it stops and says so. */
export const MAX_MODEL_CALLS_PER_RESPONSE = 10;

/**
 * How far a brainstorm goes unless the user asks otherwise (#280 "AI expand", reused by #283):
 * one level of new topics, at most this many ideas.
 */
export const BRAINSTORM_DEFAULTS = { levels: 1, maxIdeas: 5 } as const;

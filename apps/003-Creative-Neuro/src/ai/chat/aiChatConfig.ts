/**
 * AI chat settings, in one place (spec #249).
 * Path: src/ai/chat/aiChatConfig.ts
 */

/** The Gemini model the chat uses (sent to the AI proxy as `model`). */
export const GEMINI_CHAT_MODEL_ID = 'gemini-2.5-flash';

/** The most times one response may call the model before it stops and says so. */
export const MAX_MODEL_CALLS_PER_RESPONSE = 10;

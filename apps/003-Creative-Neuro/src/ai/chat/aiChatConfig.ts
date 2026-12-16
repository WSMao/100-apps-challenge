/**
 * AI chat settings, in one place (spec #249).
 * Path: src/ai/chat/aiChatConfig.ts
 */

/** The Gemini model the chat uses (sent to the AI proxy as `model`). */
export const GEMINI_CHAT_MODEL_ID = 'gemini-3.5-flash';

/** The most times one response may call the model before it stops and says so. */
export const MAX_MODEL_CALLS_PER_RESPONSE = 10;

/**
 * Brainstorming defaults, shared by brainstorming in the chat (#283) and the MindMap's right-click
 * "AI 延伸" (#280): how many levels of ideas, and how many ideas per topic at most, when the user
 * does not say.
 */
export const BRAINSTORM_DEFAULT_LEVELS = 1;
export const BRAINSTORM_DEFAULT_IDEAS = 5;

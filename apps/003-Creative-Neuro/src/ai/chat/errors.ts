/**
 * AI chat - model failures that are not AI proxy errors (spec #249)
 * Path: src/ai/chat/errors.ts
 */

/** The model answered, but with nothing usable (blocked prompt, empty or cut-off answer). */
export class ChatModelResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatModelResponseError';
  }
}

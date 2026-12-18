/**
 * Chat sessions made by unit tests. Each session listens to the shared store; tests create them
 * with `createTestChatSession` and call `disposeTestChatSessions` in `afterEach`, so no session
 * of an earlier test keeps listening.
 */
import { createChatSession, type ChatSession, type ChatSessionOptions } from '../../src/ai/chat/index.ts';

const sessions: ChatSession[] = [];

export function createTestChatSession(options: ChatSessionOptions): ChatSession {
  const session = createChatSession(options);
  sessions.push(session);
  return session;
}

export function disposeTestChatSessions(): void {
  for (const session of sessions.splice(0)) session.dispose();
}

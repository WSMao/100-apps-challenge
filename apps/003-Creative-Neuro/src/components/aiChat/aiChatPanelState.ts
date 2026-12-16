/**
 * AI chat panel - open/closed (spec #249). UI state only: never in project data.
 * Path: src/components/aiChat/aiChatPanelState.ts
 */
import { observableValue } from '../../utils/observableValue.ts';

export const aiChatPanelOpen = observableValue(false);

export function toggleAiChatPanel(): void {
  aiChatPanelOpen.set(!aiChatPanelOpen.get());
}

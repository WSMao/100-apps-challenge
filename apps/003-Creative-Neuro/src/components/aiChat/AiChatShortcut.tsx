/**
 * ⌘J / Ctrl+J opens and closes the AI chat panel (spec #249). Works while typing too, so the
 * same keys close the panel from its own input.
 * Path: src/components/aiChat/AiChatShortcut.tsx
 */
import React, { useEffect } from 'react';
import { toggleAiChatPanel } from './aiChatPanelState.ts';

export const AiChatShortcut: React.FC = () => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== 'j' || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      toggleAiChatPanel();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, []);
  return null;
};

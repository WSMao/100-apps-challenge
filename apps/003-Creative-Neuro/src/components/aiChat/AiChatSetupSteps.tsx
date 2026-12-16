/**
 * AI chat panel - the `.env.local` setup steps shown with a "no Key" or "proxy unreachable" notice
 * (chat responses, voice input, the check when the panel opens).
 * Path: src/components/aiChat/AiChatSetupSteps.tsx
 */
import React from 'react';
import type { AiChatEndNotice } from './aiChatEndNotice.ts';

export const AiChatSetupSteps: React.FC<{ setup: NonNullable<AiChatEndNotice['setup']>; isDark: boolean }> = ({ setup, isDark }) => (
  <div className={isDark ? 'text-slate-300' : 'text-slate-600'} data-testid="ai-chat-setup-hint">
    <div>{setup.title}</div>
    <ol className="list-decimal pl-4">
      {setup.steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
  </div>
);

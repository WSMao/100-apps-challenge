/**
 * AI chat panel - the setup hint at the top of the panel (spec #249 review, D1). Each time the
 * panel opens it asks the AI proxy whether a Key is set (`aiSetupProblem`); when the AI is not set
 * up (no Key, or no proxy) it says so with the `.env.local` steps, before the user sends anything.
 * Path: src/components/aiChat/AiChatSetupNotice.tsx
 */
import React, { useEffect, useState } from 'react';
import type { AiProxyErrorCode } from '../../ai/aiProxyContract.ts';
import { useMessages } from '../../i18n/index.ts';
import { aiProxyErrorNotice } from './aiChatEndNotice.ts';
import { aiSetupProblem } from './aiChatSetupCheck.ts';
import { AiChatSetupSteps } from './AiChatSetupSteps.tsx';

export const AiChatSetupNotice: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const m = useMessages();
  const [problem, setProblem] = useState<AiProxyErrorCode | null>(null);

  // Mounted with the open panel, so this runs once per opening.
  useEffect(() => {
    const controller = new AbortController();
    aiSetupProblem({ signal: controller.signal }).then(
      (found) => setProblem(found),
      () => {}, // aborted: the panel closed meanwhile
    );
    return () => controller.abort();
  }, []);

  if (!problem) return null;
  const notice = aiProxyErrorNotice(problem, m);
  return (
    <div
      className={`shrink-0 border-b px-3 py-2 text-xs space-y-1 ${
        isDark ? 'border-slate-800 bg-amber-950/40 text-amber-200' : 'border-slate-200 bg-amber-50 text-amber-800'
      }`}
      role="status"
      data-testid="ai-chat-setup-check"
      data-problem={problem}
    >
      <div>{notice.text}</div>
      {notice.setup && <AiChatSetupSteps setup={notice.setup} isDark={isDark} />}
    </div>
  );
};

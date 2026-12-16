/**
 * AI chat panel - under one AI response: what it created, changed and deleted (click an object
 * to select it and bring it into view; deleted ones are listed but not clickable), and which
 * locked objects stopped it (#269).
 * Path: src/components/aiChat/AiChatChangeList.tsx
 */
import React from 'react';
import { Lock } from 'lucide-react';
import {
  lockRefusals,
  responseChanges,
  type AssistantChatMessage,
  type CanvasChanges,
  type ChangedObject,
} from '../../ai/chat/index.ts';
import { useMessages } from '../../i18n/index.ts';
import type { Messages } from '../../i18n/en.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { revealChangedObject } from './revealChangedObject.ts';

const GROUPS = [
  ['created', 'changesCreated'],
  ['modified', 'changesModified'],
  ['deleted', 'changesDeleted'],
] as const satisfies ReadonlyArray<readonly [keyof CanvasChanges, keyof Messages['aiChat']]>;

/** What one response changed and which locked objects stopped it, computed once per response. */
export interface ChangeReport {
  changes: CanvasChanges;
  locked: ChangedObject[];
  /** True when there is a change list or a Lock refusal to show. */
  hasContent: boolean;
}

export function changeReport(batches: AssistantChatMessage['batches']): ChangeReport {
  const changes = responseChanges(batches);
  const locked = lockRefusals(batches);
  return { changes, locked, hasContent: GROUPS.some(([change]) => changes[change].length > 0) || locked.length > 0 };
}

export const AiChatChangeList: React.FC<{ report: ChangeReport; isDark: boolean }> = ({ report, isDark }) => {
  const m = useMessages();
  const { changes, locked } = report;
  if (!report.hasContent) return null;
  const groups = GROUPS.filter(([change]) => changes[change].length > 0);

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  return (
    <div className="text-xs space-y-1.5 pt-1" data-testid="ai-chat-changes">
      {groups.length > 0 && (
        <div className={`font-medium ${muted}`}>{m.aiChat.changes}</div>
      )}
      {groups.map(([change, label]) => (
        <div key={change} className="flex gap-1.5" data-testid={`ai-chat-changes-${change}`}>
          <span className={`shrink-0 ${muted}`}>{m.aiChat.changeGroup(m.aiChat[label])}</span>
          <ul className="flex flex-wrap gap-1 min-w-0">
            {changes[change].map((object) => (
              <li key={`${object.kind}:${object.id}`} className="min-w-0">
                {change === 'deleted' ? (
                  <span
                    className={`inline-block max-w-full truncate line-through ${muted}`}
                    title={m.aiChat.changeGone(objectName(object, m))}
                    data-testid="ai-chat-change-item"
                    data-object-id={object.id}
                  >
                    {objectName(object, m)}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={`max-w-full truncate rounded px-1 -mx-0.5 underline decoration-dotted underline-offset-2 ${
                      isDark ? 'text-indigo-300 hover:bg-slate-700' : 'text-indigo-700 hover:bg-indigo-50'
                    }`}
                    title={m.aiChat.changeShow(objectName(object, m))}
                    onClick={() => revealChangedObject(useProjectStore, object)}
                    data-testid="ai-chat-change-item"
                    data-object-id={object.id}
                  >
                    {objectName(object, m)}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {locked.length > 0 && (
        <div
          className={`rounded-md px-2 py-1.5 ${isDark ? 'bg-amber-950/60 text-amber-200' : 'bg-amber-50 text-amber-800'}`}
          role="status"
          data-testid="ai-chat-lock-refusal"
        >
          <div className="flex items-start gap-1.5">
            <Lock size={12} className="mt-0.5 shrink-0" aria-hidden />
            <div>
              {m.aiChat.lockRefused}
              {locked.map((object, index) => (
                <React.Fragment key={object.id}>
                  {index > 0 && m.aiChat.listSeparator}
                  <span className="font-medium">{objectName(object, m)}</span>
                </React.Fragment>
              ))}
              <div className="opacity-80">{m.aiChat.lockRefusedHint}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** e.g. `Shape "Start"` (zh-TW `圖形「Start」`), or just `Connector` when it has no text. */
function objectName(object: ChangedObject, m: Messages): string {
  const kinds = m.aiChat.objectKinds;
  const kindKey = object.kind === 'connector' ? 'connector' : object.type;
  const kind = kindKey && kindKey in kinds ? kinds[kindKey as keyof typeof kinds] : kinds.object;
  return object.name ? m.aiChat.namedObject(kind, object.name) : kind;
}

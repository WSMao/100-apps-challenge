import React from 'react';
import { createPortal } from 'react-dom';
import { FileInput, X, Check } from 'lucide-react';
import type { UnifiedExportPayload } from '../../utils/exportUtils.ts';
import type { Page } from '../../types/index.ts';
import { useMessages } from '../../i18n/index.ts';

export interface ImportPageModalProps {
  isOpen: boolean;
  isDark: boolean;
  payload: UnifiedExportPayload | null;
  selectedPageIds: string[];
  isImporting?: boolean;
  onTogglePage: (pageId: string) => void;
  onToggleAll: () => void;
  onConfirm: () => void;
  onClose: () => void;
}

export const ImportPageModal: React.FC<ImportPageModalProps> = ({
  isOpen,
  isDark,
  payload,
  selectedPageIds,
  isImporting = false,
  onTogglePage,
  onToggleAll,
  onConfirm,
  onClose,
}) => {
  const m = useMessages();
  if (!isOpen || !payload) return null;

  const orderedPageIds = (() => {
    const ids: string[] = [];
    for (const pid of payload.project?.pageIds || []) {
      if (payload.pages[pid] && !ids.includes(pid)) {
        ids.push(pid);
      }
    }
    for (const pid of Object.keys(payload.pages || {})) {
      if (!ids.includes(pid)) {
        ids.push(pid);
      }
    }
    return ids;
  })();

  const pages: Page[] = orderedPageIds
    .map((id) => payload.pages[id])
    .filter((p): p is Page => Boolean(p));

  const selectedSet = new Set(selectedPageIds);
  const allSelected = pages.length > 0 && pages.every((p) => selectedSet.has(p.id));

  const modalContent = (
    <div
      className="fixed inset-0 z-[999999] flex flex-col items-center justify-start pt-20 pb-8 px-4 overflow-y-auto bg-black/60 backdrop-blur-sm select-none"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-lg rounded-2xl shadow-2xl border overflow-hidden p-6 space-y-4 max-h-[calc(100vh-110px)] flex flex-col transition-all ${
          isDark
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-800'
        }`}
        onClick={(e) => e.stopPropagation()}
        data-testid="import-page-modal"
      >
        <div className="flex items-center justify-between border-b pb-3 border-slate-800/60 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
              <FileInput className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold text-base truncate">{m.importPages.title}</h3>
              <p className="text-xs text-slate-400 truncate">
                {m.importPages.from(payload.project?.name || m.importPages.fallbackProject)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={m.importPages.close}
            className={`p-1.5 rounded-lg transition cursor-pointer shrink-0 ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
            }`}
            data-testid="import-page-close-btn"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-between text-xs shrink-0">
          <button
            type="button"
            onClick={onToggleAll}
            className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
            data-testid="import-page-toggle-all-btn"
          >
            {allSelected ? m.importPages.deselectAll : m.importPages.selectAll}
          </button>
          <span className="text-slate-400">
            {m.importPages.selectedCount(selectedPageIds.length, pages.length)}
          </span>
        </div>

        <div className="overflow-y-auto space-y-2 flex-1 pr-1 py-1">
          {pages.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-400">
              {m.importPages.empty}
            </div>
          ) : (
            pages.map((page) => {
              const isChecked = selectedSet.has(page.id);
              const nodeCount = Array.isArray(page.nodeIds)
                ? page.nodeIds.length
                : Object.keys(page.nodes || {}).length;
              const edgeCount = Array.isArray(page.edgeIds)
                ? page.edgeIds.length
                : Object.keys(page.edges || {}).length;

              return (
                <label
                  key={page.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition ${
                    isChecked
                      ? isDark
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-emerald-50 border-emerald-300'
                      : isDark
                      ? 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                  }`}
                  data-testid={`import-page-item-${page.id}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onTogglePage(page.id)}
                      className="w-4 h-4 rounded border-slate-600 text-emerald-500 focus:ring-emerald-500 cursor-pointer shrink-0"
                      data-testid={`import-page-checkbox-${page.id}`}
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-sm truncate">
                        {page.title || page.name || m.pages.untitled}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {m.importPages.counts(nodeCount, edgeCount)}
                      </div>
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-800/60 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 rounded-xl text-xs font-medium cursor-pointer transition ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
            data-testid="import-page-cancel-btn"
          >
            {m.importPages.cancel}
          </button>
          <button
            type="button"
            disabled={selectedPageIds.length === 0 || isImporting}
            onClick={onConfirm}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:pointer-events-none text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-emerald-500/20 cursor-pointer transition"
            data-testid="import-page-confirm-btn"
          >
            <Check className="w-4 h-4" />
            <span>
              {isImporting ? m.importPages.importing : m.importPages.importSelected(selectedPageIds.length)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};

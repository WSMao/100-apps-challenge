/**
 * Creative-Neuro Diagram Subsystem - Shared Mermaid Toggle & Pop-out Menu Controls
 * Path: src/components/diagram/DiagramMermaidControls.tsx
 *
 * Shared between Page DiagramContainerBox header and DiagramDocumentFocusWorkspace header.
 * Provides:
 * - Mermaid panel toggle button
 * - Adjacent Pop-out Menu with Mermaid Type selector (Flowchart, Sequence, State, Class),
 *   syntax preview, Pure Mermaid Mode checkbox, and out-of-scope object warning/confirmation.
 */

import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Code2 } from 'lucide-react';
import type { DiagramDocument, MermaidDiagramType } from '../../types/index.ts';
import {
  MERMAID_TYPE_OPTIONS,
  getMermaidTypePreview,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';

export interface DiagramMermaidControlsProps {
  diagramPath: string[];
  doc: DiagramDocument;
  isDark: boolean;
  variant?: 'page' | 'focus';
  initialMenuOpen?: boolean;
}

export const DiagramMermaidControls: React.FC<DiagramMermaidControlsProps> = ({
  diagramPath,
  doc,
  isDark,
  variant = 'page',
  initialMenuOpen = false,
}) => {
  const toggleDiagramMermaidPanel = useProjectStore(
    (s) => s.toggleDiagramMermaidPanel
  );
  const setDiagramMermaidType = useProjectStore((s) => s.setDiagramMermaidType);
  const requestDiagramPureMermaidMode = useProjectStore(
    (s) => s.requestDiagramPureMermaidMode
  );
  const confirmDiagramPureMermaidMode = useProjectStore(
    (s) => s.confirmDiagramPureMermaidMode
  );
  const cancelDiagramPureMermaidMode = useProjectStore(
    (s) => s.cancelDiagramPureMermaidMode
  );
  const storePureMermaidPendingWarning = useProjectStore(
    (s) => s.pureMermaidPendingWarning
  );
  const pureMermaidPendingWarning =
    typeof window === 'undefined'
      ? useProjectStore.getState().pureMermaidPendingWarning
      : storePureMermaidPendingWarning;

  const [menuOpen, setMenuOpen] = useState(initialMenuOpen);
  const containerRef = useRef<HTMLDivElement>(null);

  const diagramId = diagramPath[diagramPath.length - 1] || 'diagram';
  const mermaidType: MermaidDiagramType = doc.mermaidType || 'flowchart';
  const hasPendingWarning =
    Boolean(pureMermaidPendingWarning) &&
    pureMermaidPendingWarning?.diagramId === diagramId &&
    (pureMermaidPendingWarning?.outOfScopeNodeIds.length ?? 0) > 0;

  useEffect(() => {
    if (hasPendingWarning) {
      setMenuOpen(true);
    }
  }, [hasPendingWarning]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const handleTogglePanel = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleDiagramMermaidPanel(diagramPath);
  };

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMenuOpen((prev) => !prev);
  };

  const handlePureModeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    requestDiagramPureMermaidMode(diagramPath, e.target.checked);
  };

  const toggleTestId =
    variant === 'focus'
      ? 'diagram-focus-mermaid-toggle'
      : `diagram-mermaid-toggle-${diagramId}`;
  const menuBtnTestId =
    variant === 'focus'
      ? 'focus-diagram-mermaid-menu-btn'
      : `diagram-mermaid-menu-btn-${diagramId}`;

  const isHighlighted = Boolean(doc.mermaidPanelOpen || doc.pureMermaidMode);

  return (
    <div
      ref={containerRef}
      className="nodrag nopan relative inline-flex items-center"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="inline-flex items-center rounded-md overflow-hidden border border-transparent">
        <button
          type="button"
          data-testid={toggleTestId}
          aria-pressed={Boolean(doc.mermaidPanelOpen)}
          onClick={handleTogglePanel}
          title="Toggle Mermaid Editor Panel"
          className={`flex items-center gap-1 font-medium transition cursor-pointer ${
            variant === 'focus'
              ? 'px-2.5 py-1 text-xs rounded-l-lg'
              : 'px-1.5 py-0.5 text-[10px] rounded-l'
          } ${
            isHighlighted
              ? 'bg-indigo-500/20 text-indigo-400 border border-indigo-500/40'
              : isDark
              ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
          }`}
        >
          <Code2 className={variant === 'focus' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
          <span>Mermaid</span>
        </button>

        <button
          type="button"
          data-testid={menuBtnTestId}
          aria-expanded={menuOpen}
          onClick={handleToggleMenu}
          title="Mermaid Options (Mermaid Type & Pure Mermaid Mode)"
          className={`flex items-center justify-center border-l transition cursor-pointer ${
            variant === 'focus'
              ? 'px-1.5 py-1.5 rounded-r-lg'
              : 'px-1 py-1 rounded-r'
          } ${
            isHighlighted
              ? 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40'
              : isDark
              ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
          }`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      {menuOpen && (
        <div
          data-testid="diagram-mermaid-popover"
          onClick={(e) => e.stopPropagation()}
          className={`absolute right-0 top-full mt-1.5 w-72 p-3 rounded-xl border shadow-2xl z-50 space-y-2.5 text-xs ${
            isDark
              ? 'bg-slate-900/95 border-slate-700 text-slate-100 shadow-black/60'
              : 'bg-white/95 border-slate-200 text-slate-800 shadow-slate-300/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Mermaid Settings
            </span>
          </div>

          {/* Mermaid Type Dropdown */}
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-400">
              Mermaid Type
            </label>
            <select
              value={mermaidType}
              data-testid="diagram-mermaid-type-select"
              onChange={(e) =>
                setDiagramMermaidType(
                  diagramPath,
                  e.target.value as MermaidDiagramType
                )
              }
              className={`w-full text-xs rounded-lg px-2 py-1.5 border outline-none cursor-pointer ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-100 focus:border-indigo-500'
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-indigo-500'
              }`}
            >
              {MERMAID_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Syntax Preview */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              Syntax Preview ({mermaidType})
            </span>
            <pre
              data-testid="diagram-mermaid-type-preview"
              className={`p-2 rounded-lg text-[10px] font-mono overflow-x-auto leading-relaxed border ${
                isDark
                  ? 'bg-slate-950/80 border-slate-800 text-slate-300'
                  : 'bg-slate-100/80 border-slate-200 text-slate-700'
              }`}
            >
              {getMermaidTypePreview(mermaidType)}
            </pre>
          </div>

          {/* Pure Mermaid Mode Checkbox */}
          <div className="pt-1 border-t border-slate-700/40 space-y-2">
            <label
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition ${
                doc.pureMermaidMode
                  ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-400'
                  : isDark
                  ? 'bg-slate-800/70 border-slate-700 text-slate-200 hover:border-indigo-500/50'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-indigo-400'
              }`}
            >
              <span>Pure Mermaid mode</span>
              <input
                type="checkbox"
                data-testid="diagram-pure-mermaid-checkbox"
                checked={Boolean(doc.pureMermaidMode)}
                onChange={handlePureModeChange}
                className="accent-indigo-500 cursor-pointer"
              />
            </label>

            {hasPendingWarning && pureMermaidPendingWarning && (
              <div
                data-testid="diagram-pure-mermaid-warning"
                className="p-2.5 rounded-lg border border-amber-500/50 bg-amber-500/10 text-amber-400 space-y-2"
              >
                <div className="flex items-start gap-1.5 text-[11px] leading-snug">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    The canvas has {pureMermaidPendingWarning.outOfScopeNodeIds.length}{' '}
                    object(s) that {mermaidType} does not support (highlighted on the canvas). Confirming removes them and switches to pure Mermaid mode.
                  </span>
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    data-testid="diagram-pure-mermaid-cancel"
                    onClick={() => cancelDiagramPureMermaidMode()}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition ${
                      isDark
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-testid="diagram-pure-mermaid-confirm"
                    onClick={() => confirmDiagramPureMermaidMode(diagramPath)}
                    className="px-2 py-1 rounded text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer transition"
                  >
                    Remove and Switch
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

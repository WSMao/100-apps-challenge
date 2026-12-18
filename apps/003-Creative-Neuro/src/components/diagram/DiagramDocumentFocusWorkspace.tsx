/**
 * Creative-Neuro Diagram Subsystem - Focus Mode Fullscreen Workspace
 * Path: src/components/diagram/DiagramDocumentFocusWorkspace.tsx
 *
 * Renders the upgraded Diagram Focus Mode for DiagramDocument containers:
 * - Full Page Toolbar on the left (identical drawing & object creation tools)
 * - Live DiagramViewportCanvas filling the center workspace
 * - Focus Control Header with Reading/Edit toggle, Fit, Auto Layout (1s flash + Continuous),
 *   and Auto Layout Pop-out Menu (Line Jump, Connector, Spacing, Continuous, Direction)
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Edit3,
  Scan,
  Workflow,
} from 'lucide-react';
import type { DiagramDocument, NeuroNode } from '../../types/index.ts';
import { createDefaultDiagramDocument, resolveDiagramByPath } from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { Toolbar } from '../workspace/Toolbar.tsx';
import { DiagramViewportCanvas } from './DiagramViewportCanvas.tsx';
import { DiagramAutoLayoutControls } from './DiagramAutoLayoutControls.tsx';
import { DiagramMermaidControls } from './DiagramMermaidControls.tsx';
import { DiagramMermaidPanel } from './DiagramMermaidPanel.tsx';
import { pressEscapeInDiagramFocus } from './diagramFocusNavigation.ts';
import {
  diagramPageFrameSize,
  enterDiagramFocusView,
  exitDiagramFocusView,
  type DiagramFocusViewContext,
} from './diagramFocusViewport.ts';
import { messages, useMessages } from '../../i18n/index.ts';

export interface DiagramDocumentFocusWorkspaceProps {
  /** Full Focus path: `[topLevelDiagramId, ...nestedDiagramIds]` (the last id is the one shown). */
  diagramPath?: string[];
  /** A top-level Diagram id; shorthand for `diagramPath={[diagramId]}`. */
  diagramId?: string;
  node: NeuroNode;
  /** Leaves Focus entirely (Back to Canvas / Done). `Esc` x2 climbs one level instead. */
  onClose: () => void;
  /** Fills its parent instead of the whole screen and has no Back / Done (the editable conversion preview, #310). */
  embedded?: boolean;
}

export const DiagramDocumentFocusWorkspace: React.FC<
  DiagramDocumentFocusWorkspaceProps
> = ({ diagramPath: diagramPathProp, diagramId: diagramIdProp, node, onClose, embedded = false }) => {
  const m = useMessages();
  const diagramPath = diagramPathProp ?? [diagramIdProp ?? node.id];
  const diagramId = diagramPath[diagramPath.length - 1];
  const parentPath = diagramPath.length > 1 ? diagramPath.slice(0, -1) : null;
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const nodes = useProjectStore((s) => s.nodes);
  const setDiagramMode = useProjectStore((s) => s.setDiagramMode);
  const fitDiagramViewport = useProjectStore((s) => s.fitDiagramViewport);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const updateDiagramInnerNode = useProjectStore((s) => s.updateDiagramInnerNode);
  const setFocusedDiagramPath = useProjectStore((s) => s.setFocusedDiagramPath);

  const doc: DiagramDocument =
    node.data?.diagram || createDefaultDiagramDocument();
  const initialTitle =
    node.data?.title || node.data?.label || messages().defaults.untitledDiagram;
  const [titleDraft, setTitleDraft] = useState(initialTitle);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({
    w: 1024,
    h: 640,
  });
  const canvasHostRef = useRef<HTMLDivElement>(null);
  // Page and Focus share one view (ADR-0006): scale the viewport on entry, restore it on exit.
  const pageFrameRef = useRef(diagramPageFrameSize(node, doc));
  const focusViewRef = useRef<DiagramFocusViewContext | null>(null);

  useEffect(() => {
    setTitleDraft(node.data?.title || node.data?.label || messages().defaults.untitledDiagram);
  }, [node.data?.title, node.data?.label]);

  useEffect(() => {
    const el = canvasHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        if (!focusViewRef.current) {
          focusViewRef.current = enterDiagramFocusView(diagramPath, pageFrameRef.current, {
            w: rect.width,
            h: rect.height,
          });
        }
        setCanvasSize({
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      const ctx = focusViewRef.current;
      focusViewRef.current = null;
      if (ctx) exitDiagramFocusView(ctx);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagramPath.join('::')]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      // Esc x2 leaves Focus (one level when nested); an Esc that cancels another state
      // (connect mode, group edit, inline editing) does not count.
      pressEscapeInDiagramFocus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const commitTitle = (nextTitle: string) => {
    const trimmed = nextTitle.trim() || messages().defaults.untitledDiagram;
    setTitleDraft(trimmed);
    if (parentPath) {
      updateDiagramInnerNode(parentPath, diagramId, { data: { title: trimmed, label: trimmed } });
    } else {
      updateNodeData(diagramId, { title: trimmed, label: trimmed });
    }
  };

  return (
    <div
      data-testid="focus-diagram-modal"
      className={`${embedded ? 'relative h-full w-full' : 'fixed inset-0 z-[1000050]'} flex flex-col backdrop-blur-xl ${
        isDark
          ? 'bg-slate-950/95 text-slate-100'
          : 'bg-slate-100/95 text-slate-900'
      }`}
    >
      {/* Top Header Bar */}
      <header
        className={`h-14 px-4 border-b flex items-center justify-between gap-3 shrink-0 ${
          isDark
            ? 'border-slate-800 bg-slate-900/90'
            : 'border-slate-200 bg-white/90'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {!embedded && (
          <button
            type="button"
            onClick={onClose}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition cursor-pointer shrink-0 ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{m.diagram.backToCanvas}</span>
          </button>
          )}

          <div className="flex items-center gap-2 min-w-0" data-testid="focus-diagram-breadcrumb">
            {diagramPath.slice(0, -1).map((_, idx) => {
              const ancestorPath = diagramPath.slice(0, idx + 1);
              const ancestor = resolveDiagramByPath(nodes, ancestorPath)?.hostNode;
              const ancestorTitle = ancestor?.data?.title || ancestor?.data?.label || 'Diagram';
              return (
                <React.Fragment key={ancestorPath.join('::')}>
                  <button
                    type="button"
                    data-testid={`focus-diagram-breadcrumb-${ancestorPath.join('::')}`}
                    onClick={() => setFocusedDiagramPath(ancestorPath)}
                    className="text-xs font-medium text-indigo-400 hover:underline cursor-pointer truncate max-w-[140px]"
                  >
                    {ancestorTitle}
                  </button>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </React.Fragment>
              );
            })}
            <Workflow className="w-4 h-4 text-indigo-500 shrink-0" />
            <input
              type="text"
              value={titleDraft}
              data-testid="focus-diagram-title-input"
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => commitTitle(titleDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitTitle(titleDraft);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className={`text-sm font-semibold bg-transparent border border-transparent rounded px-2 py-1 outline-none min-w-[140px] max-w-[280px] truncate transition ${
                isDark
                  ? 'focus:border-indigo-500 focus:bg-slate-800/80 text-white'
                  : 'focus:border-indigo-500 focus:bg-white text-slate-900'
              }`}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="focus-diagram-mode-toggle"
            onClick={() =>
              setDiagramMode(
                diagramPath,
                doc.mode === 'reading' ? 'editing' : 'reading'
              )
            }
            className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 border cursor-pointer transition ${
              doc.mode === 'reading'
                ? 'bg-amber-500/20 text-amber-500 border-amber-500/40'
                : isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
          >
            {doc.mode === 'reading' ? (
              <>
                <BookOpen className="w-3.5 h-3.5" />
                <span>{m.diagram.reading}</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3.5 h-3.5" />
                <span>{m.diagram.edit}</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="focus-diagram-fit"
            onClick={() =>
              fitDiagramViewport(diagramPath, canvasSize.w, canvasSize.h)
            }
            title={m.diagram.fitContent}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition cursor-pointer ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span>{m.diagram.fit}</span>
          </button>

          <DiagramAutoLayoutControls
            diagramPath={diagramPath}
            doc={doc}
            isDark={isDark}
            variant="focus"
          />

          <DiagramMermaidControls
            diagramPath={diagramPath}
            doc={doc}
            isDark={isDark}
            variant="focus"
          />

          {!embedded && (
          <button
            type="button"
            data-testid="focus-diagram-done"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 transition cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{m.diagram.done}</span>
          </button>
          )}
        </div>
      </header>

      {/* Main Content: Left Page-Consistent Toolbar + Center DiagramViewportCanvas */}
      <div className="flex-1 flex relative overflow-hidden">
        <Toolbar />

        <div
          ref={canvasHostRef}
          className={`flex-1 h-full relative overflow-hidden ${
            isDark ? 'bg-slate-950' : 'bg-slate-100'
          }`}
        >
          <DiagramViewportCanvas
            diagramPath={diagramPath}
            doc={doc}
            frameWidth={canvasSize.w}
            frameHeight={canvasSize.h}
            isDark={isDark}
          />
        </div>

        {doc.mermaidPanelOpen && (
          <DiagramMermaidPanel
            diagramId={diagramId}
            doc={doc}
            isDark={isDark}
            title={node.data?.title || node.data?.label || 'diagram'}
          />
        )}
      </div>
    </div>
  );
};

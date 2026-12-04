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
  Code2,
  Edit3,
  Scan,
  Workflow,
} from 'lucide-react';
import type { DiagramDocument, NeuroNode } from '../../types/index.ts';
import { createDefaultDiagramDocument } from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { Toolbar } from '../workspace/Toolbar.tsx';
import { DiagramViewportCanvas } from './DiagramViewportCanvas.tsx';
import { DiagramAutoLayoutControls } from './DiagramAutoLayoutControls.tsx';
import { DiagramMermaidPanel } from './DiagramMermaidPanel.tsx';

export interface DiagramDocumentFocusWorkspaceProps {
  diagramId: string;
  node: NeuroNode;
  onClose: () => void;
}

export const DiagramDocumentFocusWorkspace: React.FC<
  DiagramDocumentFocusWorkspaceProps
> = ({ diagramId, node, onClose }) => {
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const setDiagramMode = useProjectStore((s) => s.setDiagramMode);
  const toggleDiagramMermaidPanel = useProjectStore(
    (s) => s.toggleDiagramMermaidPanel
  );
  const fitDiagramViewport = useProjectStore((s) => s.fitDiagramViewport);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);

  const doc: DiagramDocument =
    node.data?.diagram || createDefaultDiagramDocument();
  const initialTitle =
    node.data?.title || node.data?.label || 'Untitled Diagram';
  const [titleDraft, setTitleDraft] = useState(initialTitle);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({
    w: 1024,
    h: 640,
  });
  const canvasHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTitleDraft(node.data?.title || node.data?.label || 'Untitled Diagram');
  }, [node.data?.title, node.data?.label]);

  useEffect(() => {
    const el = canvasHostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({
          w: Math.round(rect.width),
          h: Math.round(rect.height),
        });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const commitTitle = (nextTitle: string) => {
    const trimmed = nextTitle.trim() || 'Untitled Diagram';
    setTitleDraft(trimmed);
    updateNodeData(diagramId, { title: trimmed, label: trimmed });
  };

  return (
    <div
      data-testid="focus-diagram-modal"
      className={`fixed inset-0 z-[1000050] flex flex-col backdrop-blur-xl ${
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
            <span>Back to Canvas</span>
          </button>

          <div className="flex items-center gap-2 min-w-0">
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
                diagramId,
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
                <span>Reading</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="focus-diagram-fit"
            onClick={() =>
              fitDiagramViewport(diagramId, canvasSize.w, canvasSize.h)
            }
            title="Fit Diagram Content"
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition cursor-pointer ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
          >
            <Scan className="w-3.5 h-3.5" />
            <span>Fit</span>
          </button>

          <DiagramAutoLayoutControls
            diagramPath={[diagramId]}
            doc={doc}
            isDark={isDark}
            variant="focus"
          />

          <button
            type="button"
            data-testid="focus-diagram-mermaid-toggle"
            aria-pressed={Boolean(doc.mermaidPanelOpen)}
            onClick={() => toggleDiagramMermaidPanel(diagramId)}
            title="Toggle Mermaid Editor Panel"
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition cursor-pointer ${
              doc.mermaidPanelOpen
                ? 'bg-indigo-500/20 text-indigo-400 border-indigo-500/40'
                : isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Mermaid</span>
          </button>

          <button
            type="button"
            data-testid="focus-diagram-done"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 transition cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Done (Esc)</span>
          </button>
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
            diagramId={diagramId}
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

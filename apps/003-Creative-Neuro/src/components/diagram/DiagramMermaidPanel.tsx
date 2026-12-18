/**
 * Creative-Neuro Diagram Mermaid Side Panel
 * Path: src/components/diagram/DiagramMermaidPanel.tsx
 *
 * Right-side toggleable Mermaid editor panel shared by Page Direct Editing
 * (DiagramContainerBox) and Focus Mode (FocusDiagramModal).
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FolderOpen,
  RefreshCw,
  Save,
  FileDown,
  X,
} from 'lucide-react';
import type { DiagramDocument } from '../../types/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { MermaidEditor } from '../editor/MermaidEditor.tsx';
import {
  openMermaidFileWithHandle,
  saveMermaidAsWithHandle,
  saveMermaidToLinkedFile,
} from './mermaidFileAccess.ts';
import { clampMermaidPanelWidth, resolveMermaidPanelWidth } from './mermaidPanelWidth.ts';
import { messages, useMessages } from '../../i18n/index.ts';

export interface DiagramMermaidPanelProps {
  diagramId: string;
  doc: DiagramDocument;
  isDark: boolean;
  title?: string;
  /** Width (px) used until the user drags the left edge (then the Diagram's stored width wins). */
  defaultWidth?: number;
  testId?: string;
  onClose?: () => void;
  // Optional overrides for FocusDiagramModal controlled state
  codeOverride?: string;
  syncEnabledOverride?: boolean;
  errorOverride?: string | null;
  onCodeChangeOverride?: (nextCode: string) => void;
  onSyncToCanvasOverride?: (code: string) => { ok: boolean; error?: string };
  onSyncToMermaidOverride?: () => string;
  onToggleSyncOverride?: () => void;
}

function triggerFileDownload(filename: string, content: string) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const DiagramMermaidPanel: React.FC<DiagramMermaidPanelProps> = ({
  diagramId,
  doc,
  isDark,
  title = 'diagram',
  defaultWidth,
  testId,
  onClose,
  codeOverride,
  syncEnabledOverride,
  errorOverride,
  onCodeChangeOverride,
  onSyncToCanvasOverride,
  onSyncToMermaidOverride,
  onToggleSyncOverride,
}) => {
  const m = useMessages();
  const setDiagramMermaidCode = useProjectStore((s) => s.setDiagramMermaidCode);
  const setDiagramMermaidSyncEnabled = useProjectStore(
    (s) => s.setDiagramMermaidSyncEnabled
  );
  const setDiagramMermaidFileName = useProjectStore(
    (s) => s.setDiagramMermaidFileName
  );
  const syncDiagramMermaidToCanvas = useProjectStore(
    (s) => s.syncDiagramMermaidToCanvas
  );
  const syncDiagramCanvasToMermaid = useProjectStore(
    (s) => s.syncDiagramCanvasToMermaid
  );
  const setDiagramMermaidPanelOpen = useProjectStore(
    (s) => s.setDiagramMermaidPanelOpen
  );

  const mermaidType = doc.mermaidType || 'flowchart';
  const isFlowchart = mermaidType === 'flowchart';
  const effectiveCode =
    codeOverride !== undefined ? codeOverride : doc.mermaidCode || 'flowchart TB\n';
  const syncEnabled =
    syncEnabledOverride !== undefined
      ? syncEnabledOverride
      : Boolean(doc.mermaidSyncEnabled);

  const setDiagramMermaidPanelWidth = useProjectStore(
    (s) => s.setDiagramMermaidPanelWidth
  );
  const asideRef = useRef<HTMLElement>(null);
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const width = dragWidth ?? resolveMermaidPanelWidth(doc, defaultWidth);

  // Drag the left edge: the panel sits on the right, so moving left widens it.
  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = width;
    // The panel lives inside a zoomed Page canvas: convert screen px to the panel's own CSS px.
    const rect = asideRef.current?.getBoundingClientRect();
    const scale = rect && asideRef.current?.offsetWidth ? rect.width / asideRef.current.offsetWidth : 1;
    const onMove = (ev: PointerEvent) => {
      const next = clampMermaidPanelWidth(startWidth + (startX - ev.clientX) / (scale || 1));
      setDragWidth(next);
      setDiagramMermaidPanelWidth(diagramId, next);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const [draft, setDraft] = useState<string>(effectiveCode);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(effectiveCode);
  }, [effectiveCode]);

  const activeError =
    errorOverride !== undefined ? errorOverride : localError;

  const handleEditorChange = (nextCode: string) => {
    setDraft(nextCode);
    if (onCodeChangeOverride) {
      onCodeChangeOverride(nextCode);
      return;
    }
    setDiagramMermaidCode(diagramId, nextCode);
    if (syncEnabled) {
      const res = syncDiagramMermaidToCanvas(diagramId, nextCode);
      setLocalError(res.ok ? null : res.error || m.diagram.invalidSyntax);
    } else {
      setLocalError(null);
    }
  };

  const handleSyncToCanvas = (e: React.MouseEvent) => {
    e.stopPropagation();
    const res = onSyncToCanvasOverride
      ? onSyncToCanvasOverride(draft)
      : syncDiagramMermaidToCanvas(diagramId, draft);
    setLocalError(res.ok ? null : res.error || m.diagram.invalidSyntax);
  };

  const handleSyncToMermaid = (e: React.MouseEvent) => {
    e.stopPropagation();
    const nextCode = onSyncToMermaidOverride
      ? onSyncToMermaidOverride()
      : syncDiagramCanvasToMermaid(diagramId);
    setDraft(nextCode);
    setLocalError(null);
  };

  const handleToggleSync = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onToggleSyncOverride) {
      onToggleSyncOverride();
      return;
    }
    const nextEnabled = !syncEnabled;
    setDiagramMermaidSyncEnabled(diagramId, nextEnabled);
    if (nextEnabled) {
      const res = syncDiagramMermaidToCanvas(diagramId, draft);
      setLocalError(res.ok ? null : res.error || m.diagram.invalidSyntax);
    }
  };

  const applyOpenedMermaid = (name: string, text: string) => {
    setDiagramMermaidFileName(diagramId, name);
    setDraft(text);
    const res = onSyncToCanvasOverride
      ? onSyncToCanvasOverride(text)
      : syncDiagramMermaidToCanvas(diagramId, text);
    setLocalError(res.ok ? null : res.error || m.diagram.invalidSyntax);
  };

  const handleOpenFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    applyOpenedMermaid(file.name, await file.text());
  };

  /** Open: the File System Access picker keeps a handle so Save can write back; else <input type=file>. */
  const handleOpen = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const r = await openMermaidFileWithHandle(diagramId);
      if (r.status === 'opened') applyOpenedMermaid(r.name, r.text);
      if (r.status !== 'unsupported') return;
    } catch {
      // Picker blocked (e.g. embedded / insecure context): fall back to the plain file input
    }
    fileInputRef.current?.click();
  };

  const defaultFilename =
    doc.mermaidFileName ||
    `${title.toLowerCase().replace(/[^a-z0-9-_]+/gi, '-') || 'diagram'}.mmd`;

  const downloadFallback = (filename: string) => {
    setDiagramMermaidFileName(diagramId, filename);
    triggerFileDownload(filename, draft);
  };

  const promptForName = (): string | null => {
    const prompted =
      typeof window !== 'undefined' && typeof window.prompt === 'function'
        ? window.prompt(messages().defaults.saveMermaidAs, defaultFilename)
        : defaultFilename;
    if (!prompted) return null;
    return /\.(?:mmd|md|txt)$/i.test(prompted) ? prompted : `${prompted}.mmd`;
  };

  const saveAs = async (promptOnFallback: boolean) => {
    try {
      const r = await saveMermaidAsWithHandle(diagramId, defaultFilename, draft);
      if (r.status === 'saved') {
        setDiagramMermaidFileName(diagramId, r.name);
        return;
      }
      if (r.status === 'cancelled') return;
    } catch {
      // Picker blocked: fall through to the download flow
    }
    const name = promptOnFallback ? promptForName() : defaultFilename;
    if (name) downloadFallback(name);
  };

  /** Save: write back to the opened / saved-as file when linked; otherwise behave like Save As. */
  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const r = await saveMermaidToLinkedFile(diagramId, draft);
      if (r.status === 'saved') return;
      if (r.status === 'denied') return;
    } catch {
      // Handle went stale (file moved / deleted): fall back to the Save As flow
    }
    await saveAs(false);
  };

  const handleSaveAs = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await saveAs(true);
  };

  const handleClose = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onClose) {
      onClose();
    } else {
      setDiagramMermaidPanelOpen(diagramId, false);
    }
  };

  const btnClass = `p-1 rounded transition cursor-pointer ${
    isDark
      ? 'hover:bg-slate-800 text-slate-300 hover:text-white'
      : 'hover:bg-slate-200/80 text-slate-600 hover:text-slate-900'
  }`;

  return (
    <aside
      ref={asideRef}
      data-testid={testId || `diagram-mermaid-panel-${diagramId}`}
      data-side="right"
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      data-wheel-region="true"
      style={{ width }}
      className={`nodrag nopan nowheel relative h-full shrink-0 flex flex-col border-l ${
        isDark
          ? 'bg-slate-900/95 border-slate-700/70 text-slate-200'
          : 'bg-white/95 border-slate-200 text-slate-800'
      }`}
    >
      <div
        data-testid="diagram-mermaid-resize-handle"
        role="separator"
        aria-orientation="vertical"
        title={m.diagram.resizePanel}
        onPointerDown={handleResizeStart}
        className="absolute left-0 top-0 bottom-0 w-1.5 -translate-x-1/2 z-20 cursor-col-resize hover:bg-sky-500/40 active:bg-sky-500/60 touch-none"
      />

      {/* Compact Icon Toolbar */}
      <div
        className={`h-8 px-2 flex items-center justify-between gap-1 border-b shrink-0 ${
          isDark
            ? 'border-slate-800 bg-slate-950/60'
            : 'border-slate-200 bg-slate-50/90'
        }`}
      >
        <div className="flex items-center gap-0.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".mmd,.md,.txt,text/plain"
            onChange={handleOpenFileChange}
            data-testid="diagram-mermaid-file-input"
            className="hidden"
          />
          <button
            type="button"
            data-testid="diagram-mermaid-open"
            onClick={handleOpen}
            title={m.diagram.openFile}
            className={btnClass}
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="diagram-mermaid-save"
            onClick={handleSave}
            title={m.diagram.saveFile}
            className={btnClass}
          >
            <Save className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="diagram-mermaid-save-as"
            onClick={handleSaveAs}
            title={m.diagram.saveFileAs}
            className={btnClass}
          >
            <FileDown className="w-3.5 h-3.5" />
          </button>
          <div
            className={`h-3.5 w-px mx-0.5 ${
              isDark ? 'bg-slate-700' : 'bg-slate-300'
            }`}
          />
          <button
            type="button"
            data-testid="diagram-mermaid-to-canvas"
            disabled={!isFlowchart}
            onClick={handleSyncToCanvas}
            title={
              isFlowchart
                ? m.diagram.syncToCanvas
                : m.diagram.previewOnly(mermaidType)
            }
            className={`${btnClass} disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="diagram-canvas-to-mermaid"
            onClick={handleSyncToMermaid}
            title={m.diagram.syncToMermaid}
            className={btnClass}
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-testid="diagram-mermaid-sync-toggle"
            aria-pressed={syncEnabled}
            onClick={handleToggleSync}
            title={
              syncEnabled
                ? m.diagram.syncOn
                : m.diagram.syncOff
            }
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 cursor-pointer transition ${
              syncEnabled
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                : isDark
                ? 'hover:bg-slate-800 text-slate-400'
                : 'hover:bg-slate-200/80 text-slate-500'
            }`}
          >
            <RefreshCw className="w-3 h-3" />
            <span>{m.diagram.sync}</span>
          </button>
        </div>
        <button
          type="button"
          data-testid="diagram-mermaid-close"
          onClick={handleClose}
          title={m.diagram.closePanel}
          className={btnClass}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {activeError && (
        <div
          data-testid="diagram-mermaid-syntax-error"
          className="px-2.5 py-1.5 text-[11px] bg-rose-500/15 text-rose-400 border-b border-rose-500/30 flex items-center gap-1.5 shrink-0"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate" title={activeError}>
            {activeError}
          </span>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-hidden relative">
        <MermaidEditor
          value={draft}
          onChange={handleEditorChange}
          error={activeError}
          allowInvalidOnChange={true}
          debounceMs={120}
          isOpen={true}
          className="!static !w-full !h-full !border-0"
        />
      </div>
    </aside>
  );
};

export default React.memo(DiagramMermaidPanel);

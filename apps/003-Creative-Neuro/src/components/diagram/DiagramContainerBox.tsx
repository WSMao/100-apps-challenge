/**
 * Creative-Neuro Diagram container box (Page Direct Editing frame around a Diagram)
 * Path: src/components/diagram/DiagramContainerBox.tsx
 *
 * Extracted from DiagramViewportCanvas.tsx without behaviour change. It and DiagramViewportCanvas
 * render each other (a Diagram hosted in a Diagram), which is fine because both are only used at
 * render time, never at module evaluation.
 */

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Edit3, Maximize2, Scan, Workflow } from 'lucide-react';
import type { DiagramDocument, NeuroNode, NeuroNodeData } from '../../types/index.ts';
import { createDefaultDiagramDocument } from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { useIsConnectorEndpointNode } from '../canvas/nodes/ConnectorHandles.tsx';
import { NodeFloatingActionBar } from '../canvas/NodeFloatingActionBar.tsx';
import { DiagramMermaidPanel } from './DiagramMermaidPanel.tsx';
import { resolveMermaidPanelWidth } from './mermaidPanelWidth.ts';
import { ResizeHandles, type ResizeDirection } from '../canvas/nodes/ResizeHandles.tsx';
import { resolveNodeStyle, verticalAlignToFlex } from '../canvas/nodes/nodeStyleUtils.ts';
import { DiagramAutoLayoutControls } from './DiagramAutoLayoutControls.tsx';
import { DiagramMermaidControls } from './DiagramMermaidControls.tsx';
import { DiagramViewportCanvas } from './DiagramViewportCanvas.tsx';
import { HEADER_HEIGHT, resolveDiagramContainerSurfaceStyle } from './diagramCanvasParts.tsx';
import { messages, useMessages } from '../../i18n/index.ts';

const pathKey = (p: string[]) => p.join('::');

export interface DiagramContainerBoxProps {
  node: NeuroNode;
  isOuterSelected: boolean;
  isDark: boolean;
  onResizeMouseDown: (e: React.MouseEvent, dir: ResizeDirection) => void;
  showPageActionBar?: boolean;
  /** Full Diagram path. Defaults to `[node.id]` (a Diagram placed directly on the Page). */
  diagramPath?: string[];
  /** Set when this Diagram is hosted inside another Diagram (its host's path). */
  parentPath?: string[];
  /** A selected Diagram-inner Connector ends at this box: its resize handles stand down. */
  resizeSuppressed?: boolean;
}

export const DiagramContainerBox: React.FC<DiagramContainerBoxProps> = ({
  node,
  isOuterSelected,
  isDark,
  onResizeMouseDown,
  showPageActionBar = false,
  diagramPath: diagramPathProp,
  parentPath,
  resizeSuppressed = false,
}) => {
  const m = useMessages();
  const id = node.id;
  const pageConnectorEnd = useIsConnectorEndpointNode(id);
  const diagramPath = diagramPathProp ?? [id];
  const isNested = Boolean(parentPath);
  const isFocusedElsewhere = useProjectStore((s) => s.focusedDiagramId === diagramPath[0]);
  const data = node.data || ({} as NeuroNodeData);
  const doc: DiagramDocument = data.diagram || createDefaultDiagramDocument();

  const fitDiagramViewport = useProjectStore((s) => s.fitDiagramViewport);
  const setDiagramMode = useProjectStore((s) => s.setDiagramMode);
  const setFocusedDiagramPath = useProjectStore((s) => s.setFocusedDiagramPath);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const setActiveDiagramSelection = useProjectStore((s) => s.setActiveDiagramSelection);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const updateDiagramInnerNode = useProjectStore((s) => s.updateDiagramInnerNode);
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const storeActiveDiagramSelection = useProjectStore((s) => s.activeDiagramSelection);
  const activeDiagramSelection =
    typeof window === 'undefined'
      ? useProjectStore.getState().activeDiagramSelection
      : storeActiveDiagramSelection;

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(data.title || data.label || messages().defaults.untitledDiagram);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const editingActive = isEditingTitle || isEditingStore;

  const selectionBelongsHere = Boolean(
    activeDiagramSelection && pathKey(activeDiagramSelection.diagramPath) === pathKey(diagramPath)
  );
  const hasInnerSelection =
    doc.mode !== 'reading' &&
    selectionBelongsHere &&
    Boolean(
      (activeDiagramSelection?.nodeIds.length ?? 0) > 0 ||
        (activeDiagramSelection?.edgeIds.length ?? 0) > 0
    );

  useEffect(() => {
    if (!editingActive) {
      setTitleDraft(data.title || data.label || messages().defaults.untitledDiagram);
    }
  }, [data.title, data.label, editingActive]);

  useEffect(() => {
    if (editingActive && titleInputRef.current) {
      titleInputRef.current.focus({ preventScroll: true });
      titleInputRef.current.select();
    }
  }, [editingActive]);

  const W = node.width ?? node.measured?.width ?? 520;
  const H = node.height ?? node.measured?.height ?? 340;
  const viewportHeight = Math.max(80, H - HEADER_HEIGHT);

  const surface = resolveDiagramContainerSurfaceStyle(data, isDark ? 'dark' : 'light');
  const resolvedTitleStyle = resolveNodeStyle(data, {
    fontSize: 12,
    textAlign: 'left',
    verticalAlign: 'middle',
  });
  const titleColor = data.color ?? data.style?.color;
  const isLocked = Boolean(node.locked || data.locked);

  const commitTitle = () => {
    if (!editingActive) return;
    const trimmed = titleDraft.trim() || messages().defaults.untitledDiagram;
    setIsEditingTitle(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    if (parentPath) {
      updateDiagramInnerNode(parentPath, id, { data: { title: trimmed, label: trimmed } });
    } else {
      updateNodeData(id, { title: trimmed, label: trimmed });
    }
  };

  const handleHeaderMouseDown = () => {
    if (parentPath) {
      setActiveDiagramSelection({
        diagramPath: parentPath,
        nodeIds: [id],
        edgeIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
      return;
    }
    setActiveDiagramSelection(null);
    if (useProjectStore.getState().selectionFilter.diagram ?? true) {
      setSelectedNodes([id]);
    }
  };

  const handleFitView = (e: React.MouseEvent) => {
    e.stopPropagation();
    fitDiagramViewport(diagramPath, W, viewportHeight);
  };

  const handleToggleMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDiagramMode(diagramPath, doc.mode === 'reading' ? 'editing' : 'reading');
  };

  const handleEnterFocus = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Path-based Focus: a Diagram inside a Diagram enters Focus at its own path
    setFocusedDiagramPath(diagramPath);
  };

  return (
    <div
      data-testid={`diagram-node-${id}`}
      data-diagram-container="true"
      data-mode={doc.mode}
      data-transparent={surface.isTransparent ? 'true' : 'false'}
      style={{
        width: W,
        height: H,
        backgroundColor: surface.backgroundColor,
        ...(isOuterSelected || surface.hasCustomBorder
          ? { borderColor: isOuterSelected ? '#06b6d4' : surface.borderColor }
          : {}),
        borderWidth: isOuterSelected ? Math.max(1.5, surface.borderWidth) : surface.borderWidth,
        borderStyle: surface.borderStyle,
        opacity: data.opacity ?? data.style?.opacity ?? 1,
      }}
      className={`group relative rounded-2xl flex flex-col overflow-visible transition-shadow pointer-events-auto ${
        isOuterSelected
          ? 'ring-2 ring-cyan-400/70 shadow-lg shadow-cyan-500/10'
          : surface.isTransparent
          ? 'border-transparent hover:border-slate-400/40'
          : 'shadow-sm'
      }`}
    >
      <ResizeHandles
        isSelected={isOuterSelected}
        testIdPrefix={isNested ? 'diagram-nested' : 'diagram'}
        onResizeMouseDown={onResizeMouseDown}
        disabled={isLocked || resizeSuppressed || pageConnectorEnd}
      />

      {showPageActionBar &&
        !isNested &&
        isOuterSelected &&
        selectedNodeCount <= 1 &&
        !hasInnerSelection && <NodeFloatingActionBar nodeId={id} />}

      <div
        data-testid={`diagram-header-${id}`}
        onMouseDown={handleHeaderMouseDown}
        className={`diagram-drag-handle h-[34px] shrink-0 px-2.5 flex items-center justify-between gap-2 rounded-t-2xl cursor-grab active:cursor-grabbing transition-opacity ${
          surface.isTransparent && !isOuterSelected
            ? 'opacity-85 group-hover:opacity-100'
            : 'opacity-100'
        } ${
          isDark
            ? surface.isTransparent
              ? 'bg-slate-900/45 text-slate-200 backdrop-blur-[2px]'
              : 'bg-slate-900/70 border-b border-slate-700/60 text-slate-100'
            : surface.isTransparent
            ? 'bg-white/60 text-slate-800 backdrop-blur-[2px]'
            : 'bg-slate-50/85 border-b border-slate-200/80 text-slate-800'
        }`}
      >
        <div
          className="flex gap-1.5 min-w-0 flex-1 self-stretch"
          style={{
            alignItems: verticalAlignToFlex(resolvedTitleStyle.verticalAlign),
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!isLocked) {
              setIsEditingTitle(true);
            }
          }}
        >
          <Workflow className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
          {editingActive ? (
            <input
              ref={titleInputRef}
              value={titleDraft}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setIsEditingTitle(false);
                  if (isEditingStore) setEditingNodeId(null);
                }
              }}
              data-testid={`diagram-title-input-${id}`}
              style={{
                fontSize: resolvedTitleStyle.fontSize,
                textAlign: resolvedTitleStyle.textAlign,
                ...(titleColor ? { color: titleColor } : {}),
              }}
              className={`nodrag nopan w-full flex-1 min-w-0 text-xs font-semibold px-1.5 py-0.5 rounded border outline-none ${
                isDark
                  ? 'bg-slate-950 border-cyan-500 text-white'
                  : 'bg-white border-cyan-500 text-slate-900'
              }`}
            />
          ) : (
            <span
              data-testid="diagram-title"
              style={{
                fontSize: resolvedTitleStyle.fontSize,
                textAlign: resolvedTitleStyle.textAlign,
                ...(titleColor ? { color: titleColor } : {}),
              }}
              className="text-xs font-semibold truncate flex-1 min-w-0"
            >
              {data.title || data.label || messages().defaults.untitledDiagram}
            </span>
          )}
        </div>

        <div className="nodrag nopan flex items-center gap-1 shrink-0">
          <DiagramAutoLayoutControls
            diagramPath={diagramPath}
            doc={doc}
            isDark={isDark}
            variant="page"
          />

          <button
            type="button"
            onClick={handleToggleMode}
            data-testid={`diagram-mode-toggle-${id}`}
            title={
              doc.mode === 'reading'
                ? m.diagram.readingTitle
                : m.diagram.editingTitle
            }
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 cursor-pointer transition ${
              doc.mode === 'reading'
                ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                : isDark
                ? 'hover:bg-slate-800 text-slate-300'
                : 'hover:bg-slate-200/80 text-slate-600'
            }`}
          >
            {doc.mode === 'reading' ? (
              <>
                <BookOpen className="w-3 h-3" />
                <span>{m.diagram.reading}</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3 h-3" />
                <span>{m.diagram.edit}</span>
              </>
            )}
          </button>

          <DiagramMermaidControls
            diagramPath={diagramPath}
            doc={doc}
            isDark={isDark}
            variant="page"
          />

          <button
            type="button"
            onClick={handleFitView}
            data-testid={`diagram-fit-${id}`}
            title={m.diagram.fitContent}
            className={`p-1 rounded cursor-pointer transition ${
              isDark
                ? 'hover:bg-slate-800 text-slate-300'
                : 'hover:bg-slate-200/80 text-slate-600'
            }`}
          >
            <Scan className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleEnterFocus}
            data-testid={`diagram-focus-${id}`}
            title={m.diagram.focusEditing}
            className={`p-1 rounded cursor-pointer transition ${
              isDark
                ? 'hover:bg-indigo-500/25 text-indigo-400'
                : 'hover:bg-indigo-100 text-indigo-600'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="nodrag nopan flex-1 min-h-0 overflow-hidden rounded-b-2xl flex flex-row">
        <div className="flex-1 min-w-0 min-h-0 h-full">
          <DiagramViewportCanvas
            diagramPath={diagramPath}
            doc={doc}
            frameWidth={doc.mermaidPanelOpen ? Math.max(160, W - resolveMermaidPanelWidth(doc)) : W}
            frameHeight={viewportHeight}
            isDark={isDark}
            suspended={isFocusedElsewhere}
          />
        </div>
        {doc.mermaidPanelOpen && (
          <DiagramMermaidPanel
            diagramId={id}
            doc={doc}
            isDark={isDark}
            title={data.title || data.label || 'diagram'}
          />
        )}
      </div>
    </div>
  );
};

/**
 * Creative-Neuro Diagram Container & Independent Viewport Canvas
 * Path: src/components/diagram/DiagramViewportCanvas.tsx
 */

import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Scan, Workflow } from 'lucide-react';
import type {
  DiagramDocument,
  DiagramViewport,
  NeuroNode,
  NeuroNodeData,
} from '../../types/index.ts';
import {
  computeDiagramWheelViewport,
  createDefaultDiagramDocument,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { sharedWheelGestureOwner } from '../../utils/canvasWheelViewport.ts';
import { NodeFloatingActionBar } from '../canvas/NodeFloatingActionBar.tsx';
import {
  ResizeHandles,
  type ResizeDirection,
} from '../canvas/nodes/ResizeHandles.tsx';
import {
  resolveNodeStyle,
  verticalAlignToFlex,
} from '../canvas/nodes/nodeStyleUtils.ts';

const HEADER_HEIGHT = 34;

export interface DiagramContainerSurfaceStyle {
  isTransparent: boolean;
  hasCustomBg: boolean;
  hasCustomBorder: boolean;
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  borderStyle: 'solid' | 'dashed' | 'dotted';
}

export function resolveDiagramContainerSurfaceStyle(
  data: Partial<NeuroNodeData> | undefined,
  _themeMode: 'light' | 'dark'
): DiagramContainerSurfaceStyle {
  const rawBg = data?.backgroundColor ?? data?.style?.backgroundColor;
  const rawBorder = data?.borderColor ?? data?.style?.borderColor;
  const hasCustomBg = Boolean(rawBg && rawBg !== 'transparent');
  const hasCustomBorder = Boolean(rawBorder && rawBorder !== 'transparent');
  const isTransparent = !hasCustomBg && !hasCustomBorder;

  return {
    isTransparent,
    hasCustomBg,
    hasCustomBorder,
    backgroundColor: hasCustomBg ? (rawBg as string) : 'transparent',
    borderColor: hasCustomBorder ? (rawBorder as string) : 'transparent',
    borderWidth:
      data?.borderWidth ?? data?.style?.borderWidth ?? (hasCustomBorder ? 1.5 : 1),
    borderStyle:
      data?.borderStyle ?? data?.style?.borderStyle ?? (hasCustomBorder ? 'solid' : 'dashed'),
  };
}

interface DiagramViewportCanvasProps {
  diagramId: string;
  doc: DiagramDocument;
  frameWidth: number;
  frameHeight: number;
  isDark: boolean;
}

export const DiagramViewportCanvas: React.FC<DiagramViewportCanvasProps> = ({
  diagramId,
  doc,
  frameWidth,
  frameHeight,
  isDark,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const setDiagramViewport = useProjectStore((s) => s.setDiagramViewport);
  const [localPanViewport, setLocalPanViewport] = useState<DiagramViewport | null>(null);
  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    latestVp: DiagramViewport;
  } | null>(null);

  const vp = localPanViewport ?? doc.viewport ?? { x: 0, y: 0, zoom: 1 };

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      const owner = sharedWheelGestureOwner.resolve(e, el, e.clientX, e.clientY);
      if (owner !== el) return;

      const storeNode = useProjectStore.getState().nodes[diagramId];
      const currentVp =
        storeNode?.data?.diagram?.viewport ?? doc.viewport ?? { x: 0, y: 0, zoom: 1 };

      const rect = el.getBoundingClientRect();
      const nextVp = computeDiagramWheelViewport(currentVp, {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        pointerX: e.clientX - rect.left,
        pointerY: e.clientY - rect.top,
        allowSideWheelZoom: true,
      });

      if (
        nextVp.x !== currentVp.x ||
        nextVp.y !== currentVp.y ||
        nextVp.zoom !== currentVp.zoom
      ) {
        e.preventDefault();
        e.stopPropagation();
        setDiagramViewport(diagramId, nextVp);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [diagramId, doc.viewport, setDiagramViewport]);

  const handleMouseDown = (e: React.MouseEvent) => {
    const isMiddleOrRight = e.button === 1 || e.button === 2;
    const isLeftReadingPan = e.button === 0 && doc.mode === 'reading';
    if (!isMiddleOrRight && !isLeftReadingPan) return;

    e.stopPropagation();
    const startVp = { ...vp };
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: startVp.x,
      origY: startVp.y,
      latestVp: startVp,
    };

    const onMouseMove = (moveEvent: MouseEvent) => {
      const state = panStateRef.current;
      if (!state || !state.active) return;
      const dx = moveEvent.clientX - state.startX;
      const dy = moveEvent.clientY - state.startY;
      const nextVp: DiagramViewport = {
        ...state.latestVp,
        x: state.origX + dx,
        y: state.origY + dy,
      };
      state.latestVp = nextVp;
      setLocalPanViewport(nextVp);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      const state = panStateRef.current;
      panStateRef.current = null;
      setLocalPanViewport(null);
      if (state && (state.latestVp.x !== startVp.x || state.latestVp.y !== startVp.y)) {
        setDiagramViewport(diagramId, state.latestVp);
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  return (
    <div
      ref={viewportRef}
      data-diagram-viewport="true"
      onMouseDown={handleMouseDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{ width: frameWidth, height: frameHeight }}
      className={`nodrag nopan relative w-full h-full overflow-hidden select-none ${
        doc.mode === 'reading' ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      <div
        data-diagram-world="true"
        style={{
          transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute top-0 left-0 w-full h-full pointer-events-none"
      >
        {doc.edges.length > 0 && (
          <svg
            className="absolute top-0 left-0 overflow-visible pointer-events-none"
            width={1}
            height={1}
          >
            {doc.edges.map((edge) => {
              const src = doc.nodes.find((n) => n.id === edge.source);
              const tgt = doc.nodes.find((n) => n.id === edge.target);
              if (!src || !tgt) return null;
              const sx = src.position.x + (src.width ?? 160) / 2;
              const sy = src.position.y + (src.height ?? 60) / 2;
              const tx = tgt.position.x + (tgt.width ?? 160) / 2;
              const ty = tgt.position.y + (tgt.height ?? 60) / 2;
              return (
                <line
                  key={edge.id}
                  x1={sx}
                  y1={sy}
                  x2={tx}
                  y2={ty}
                  stroke={isDark ? '#818cf8' : '#4f46e5'}
                  strokeWidth={1.75}
                />
              );
            })}
          </svg>
        )}

        {doc.nodes.map((innerNode) => {
          const w = innerNode.width ?? 160;
          const h = innerNode.height ?? 60;
          const bg =
            innerNode.data?.backgroundColor &&
            innerNode.data.backgroundColor !== 'transparent'
              ? innerNode.data.backgroundColor
              : isDark
              ? '#1e293b'
              : '#ffffff';
          const border =
            innerNode.data?.borderColor &&
            innerNode.data.borderColor !== 'transparent'
              ? innerNode.data.borderColor
              : isDark
              ? '#475569'
              : '#94a3b8';
          const textColor =
            innerNode.data?.color || (isDark ? '#f8fafc' : '#0f172a');

          return (
            <div
              key={innerNode.id}
              style={{
                position: 'absolute',
                left: innerNode.position.x,
                top: innerNode.position.y,
                width: w,
                height: h,
                backgroundColor: bg,
                borderColor: border,
                borderWidth: innerNode.data?.borderWidth ?? 1.5,
                borderStyle: 'solid',
                color: textColor,
              }}
              className="rounded-lg flex items-center justify-center px-2 text-xs font-medium shadow-sm"
            >
              <span className="truncate">{innerNode.data?.label || ''}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export interface DiagramContainerBoxProps {
  node: NeuroNode;
  isOuterSelected: boolean;
  isDark: boolean;
  onResizeMouseDown: (e: React.MouseEvent, dir: ResizeDirection) => void;
  showPageActionBar?: boolean;
}

export const DiagramContainerBox: React.FC<DiagramContainerBoxProps> = ({
  node,
  isOuterSelected,
  isDark,
  onResizeMouseDown,
  showPageActionBar = false,
}) => {
  const id = node.id;
  const data = node.data || ({} as NeuroNodeData);
  const doc: DiagramDocument = data.diagram || createDefaultDiagramDocument();

  const fitDiagramViewport = useProjectStore((s) => s.fitDiagramViewport);
  const setFocusedDiagramId = useProjectStore((s) => s.setFocusedDiagramId);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(
    data.title || data.label || 'Untitled Diagram'
  );
  const titleInputRef = useRef<HTMLInputElement>(null);

  const editingActive = isEditingTitle || isEditingStore;

  useEffect(() => {
    if (!editingActive) {
      setTitleDraft(data.title || data.label || 'Untitled Diagram');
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

  const surface = resolveDiagramContainerSurfaceStyle(
    data,
    isDark ? 'dark' : 'light'
  );
  const resolvedTitleStyle = resolveNodeStyle(data, {
    fontSize: 12,
    textAlign: 'left',
    verticalAlign: 'middle',
  });
  const titleColor = data.color ?? data.style?.color;
  const isLocked = Boolean(node.locked || data.locked);

  const commitTitle = () => {
    if (!editingActive) return;
    const trimmed = titleDraft.trim() || 'Untitled Diagram';
    setIsEditingTitle(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    updateNodeData(id, { title: trimmed, label: trimmed });
  };

  const handleHeaderMouseDown = () => {
    if (useProjectStore.getState().selectionFilter.diagram ?? true) {
      setSelectedNodes([id]);
    }
  };

  const handleFitView = (e: React.MouseEvent) => {
    e.stopPropagation();
    fitDiagramViewport(id, W, viewportHeight);
  };

  const handleEnterFocus = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFocusedDiagramId(id);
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
        borderWidth: isOuterSelected
          ? Math.max(1.5, surface.borderWidth)
          : surface.borderWidth,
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
        testIdPrefix="diagram"
        onResizeMouseDown={onResizeMouseDown}
        disabled={isLocked}
      />

      {showPageActionBar && isOuterSelected && selectedNodeCount <= 1 && (
        <NodeFloatingActionBar nodeId={id} />
      )}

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
              {data.title || data.label || 'Untitled Diagram'}
            </span>
          )}
        </div>

        <div className="nodrag nopan flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleFitView}
            data-testid={`diagram-fit-${id}`}
            title="Fit Diagram Content"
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
            title="Focus Editing"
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

      <div className="nodrag nopan flex-1 min-h-0 overflow-hidden rounded-b-2xl">
        <DiagramViewportCanvas
          diagramId={id}
          doc={doc}
          frameWidth={W}
          frameHeight={viewportHeight}
          isDark={isDark}
        />
      </div>
    </div>
  );
};

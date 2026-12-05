/**
 * Creative-Neuro Diagram Container & Independent Viewport Canvas
 * Path: src/components/diagram/DiagramViewportCanvas.tsx
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndVertical,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
  BookOpen,
  Edit3,
  Group,
  Lock,
  Maximize2,
  Scan,
  Trash2,
  Ungroup,
  Unlock,
  Workflow,
} from 'lucide-react';
import type {
  DiagramDocument,
  DiagramViewport,
  NeuroEdge,
  NeuroNode,
  NeuroNodeData,
  Point,
  ToolMode,
} from '../../types/index.ts';
import {
  computeDiagramWheelViewport,
  computeDragSnap,
  createDefaultDiagramDocument,
  type AlignmentGuide,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { sharedWheelGestureOwner } from '../../utils/canvasWheelViewport.ts';
import { NodeFloatingActionBar } from '../canvas/NodeFloatingActionBar.tsx';
import { DiagramMermaidPanel } from './DiagramMermaidPanel.tsx';
import {
  ResizeHandles,
  type ResizeDirection,
} from '../canvas/nodes/ResizeHandles.tsx';
import {
  resolveNodeStyle,
  verticalAlignToFlex,
} from '../canvas/nodes/nodeStyleUtils.ts';
import { DiagramAutoLayoutControls } from './DiagramAutoLayoutControls.tsx';
import { DiagramMermaidControls } from './DiagramMermaidControls.tsx';

const HEADER_HEIGHT = 34;

const INNER_COLOR_SWATCHES = [
  '#ffffff',
  '#e2e8f0',
  '#1e293b',
  '#06b6d4',
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#f43f5e',
];

const CREATABLE_INNER_TOOLS = new Set<ToolMode>([
  'shape',
  'line',
  'text',
  'image',
  'draw',
  'frame',
  'diagram',
  'mindmap',
]);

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

interface DiagramInnerFloatingActionBarProps {
  diagramId: string;
  doc: DiagramDocument;
  selectedNodeIds: string[];
  selectedEdgeIds: string[];
  isDark: boolean;
}

const DiagramInnerFloatingActionBar: React.FC<DiagramInnerFloatingActionBarProps> = ({
  diagramId,
  doc,
  selectedNodeIds,
  selectedEdgeIds,
  isDark,
}) => {
  const toggleDiagramInnerLock = useProjectStore((s) => s.toggleDiagramInnerLock);
  const groupDiagramInnerNodes = useProjectStore((s) => s.groupDiagramInnerNodes);
  const ungroupDiagramInnerNodes = useProjectStore((s) => s.ungroupDiagramInnerNodes);
  const alignDiagramInnerNodes = useProjectStore((s) => s.alignDiagramInnerNodes);
  const batchUpdateDiagramInnerNodes = useProjectStore(
    (s) => s.batchUpdateDiagramInnerNodes
  );
  const updateDiagramInnerEdge = useProjectStore((s) => s.updateDiagramInnerEdge);
  const deleteDiagramSelection = useProjectStore((s) => s.deleteDiagramSelection);

  const selectedNodes = doc.nodes.filter((n) => selectedNodeIds.includes(n.id));
  const allLocked =
    selectedNodes.length > 0 &&
    selectedNodes.every((n) => Boolean(n.locked || n.data?.locked));
  const firstGroupId = selectedNodes[0]?.groupId || selectedNodes[0]?.data?.groupId;
  const isAllSameGroup =
    Boolean(firstGroupId) &&
    selectedNodes.length >= 2 &&
    selectedNodes.every((n) => (n.groupId || n.data?.groupId) === firstGroupId);

  const btnClass = `p-1.5 rounded-lg transition cursor-pointer ${
    isDark
      ? 'hover:bg-slate-800 text-slate-200'
      : 'hover:bg-slate-100 text-slate-700'
  }`;

  return (
    <div
      data-testid={`diagram-inner-floating-bar-${diagramId}`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`nodrag nopan absolute -top-11 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 px-2 py-1 rounded-xl border shadow-lg backdrop-blur-md whitespace-nowrap ${
        isDark
          ? 'bg-slate-900/95 border-slate-700 text-slate-100'
          : 'bg-white/95 border-slate-200 text-slate-800'
      }`}
    >
      {selectedNodeIds.length > 0 && (
        <>
          <div className="flex items-center gap-0.5 pr-1 border-r border-slate-300/40">
            {INNER_COLOR_SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                title={`Fill ${color}`}
                onClick={() =>
                  batchUpdateDiagramInnerNodes(diagramId, selectedNodeIds, {
                    data: { backgroundColor: color },
                  })
                }
                style={{ backgroundColor: color }}
                className="w-3.5 h-3.5 rounded-full border border-slate-400/50 cursor-pointer hover:scale-110 transition-transform"
              />
            ))}
          </div>

          <button
            type="button"
            title={allLocked ? 'Unlock' : 'Lock'}
            data-testid={`diagram-inner-lock-${diagramId}`}
            onClick={() => toggleDiagramInnerLock(diagramId, selectedNodeIds)}
            className={`${btnClass} ${allLocked ? 'text-amber-500' : ''}`}
          >
            {allLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          </button>

          {selectedNodeIds.length >= 2 && (
            <>
              <button
                type="button"
                title={isAllSameGroup ? 'Ungroup (⌘G)' : 'Logical Group (⌘G)'}
                data-testid={`diagram-inner-group-${diagramId}`}
                onClick={() => {
                  if (isAllSameGroup && firstGroupId) {
                    ungroupDiagramInnerNodes(diagramId, firstGroupId);
                  } else {
                    groupDiagramInnerNodes(diagramId, selectedNodeIds);
                  }
                }}
                className={btnClass}
              >
                {isAllSameGroup ? (
                  <Ungroup className="w-3.5 h-3.5" />
                ) : (
                  <Group className="w-3.5 h-3.5" />
                )}
              </button>

              <div className="flex items-center gap-0.5 pl-1 border-l border-slate-300/40">
                <button
                  type="button"
                  title="Align Left"
                  onClick={() => alignDiagramInnerNodes(diagramId, selectedNodeIds, 'align-left')}
                  className={btnClass}
                >
                  <AlignLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Align Center Horizontal"
                  onClick={() =>
                    alignDiagramInnerNodes(diagramId, selectedNodeIds, 'align-center-h')
                  }
                  className={btnClass}
                >
                  <AlignCenterHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Align Right"
                  onClick={() => alignDiagramInnerNodes(diagramId, selectedNodeIds, 'align-right')}
                  className={btnClass}
                >
                  <AlignRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Align Top"
                  onClick={() => alignDiagramInnerNodes(diagramId, selectedNodeIds, 'align-top')}
                  className={btnClass}
                >
                  <AlignStartVertical className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Align Middle Vertical"
                  onClick={() =>
                    alignDiagramInnerNodes(diagramId, selectedNodeIds, 'align-center-v')
                  }
                  className={btnClass}
                >
                  <AlignCenterVertical className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Align Bottom"
                  onClick={() => alignDiagramInnerNodes(diagramId, selectedNodeIds, 'align-bottom')}
                  className={btnClass}
                >
                  <AlignEndVertical className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </>
      )}

      {selectedEdgeIds.length > 0 && selectedNodeIds.length === 0 && (
        <div className="flex items-center gap-1 pr-1 border-r border-slate-300/40">
          {(['smoothstep', 'straight', 'bezier'] as const).map((routing) => (
            <button
              key={routing}
              type="button"
              onClick={() => {
                for (const eid of selectedEdgeIds) {
                  updateDiagramInnerEdge(diagramId, eid, {
                    data: { routingType: routing },
                  });
                }
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium capitalize cursor-pointer ${
                isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {routing}
            </button>
          ))}
        </div>
      )}

      <button
        type="button"
        title="Delete Selected"
        data-testid={`diagram-inner-delete-${diagramId}`}
        onClick={() =>
          deleteDiagramSelection(diagramId, {
            nodeIds: selectedNodeIds,
            edgeIds: selectedEdgeIds,
          })
        }
        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/15 transition cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

function computeInnerEdgeSvgPath(
  src: NeuroNode,
  tgt: NeuroNode,
  routingType: string | undefined
): { d: string; sx: number; sy: number; tx: number; ty: number } {
  const sx = src.position.x + (src.width ?? 160) / 2;
  const sy = src.position.y + (src.height ?? 60) / 2;
  const tx = tgt.position.x + (tgt.width ?? 160) / 2;
  const ty = tgt.position.y + (tgt.height ?? 60) / 2;

  if (routingType === 'straight') {
    return { d: `M ${sx} ${sy} L ${tx} ${ty}`, sx, sy, tx, ty };
  }
  if (routingType === 'bezier') {
    const cx = (sx + tx) / 2;
    return { d: `M ${sx} ${sy} C ${cx} ${sy}, ${cx} ${ty}, ${tx} ${ty}`, sx, sy, tx, ty };
  }
  const midX = (sx + tx) / 2;
  return {
    d: `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty} L ${tx} ${ty}`,
    sx,
    sy,
    tx,
    ty,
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
  const toolMode = useProjectStore((s) => s.toolMode);
  const setToolMode = useProjectStore((s) => s.setToolMode);
  const storeActiveDiagramSelection = useProjectStore((s) => s.activeDiagramSelection);
  const activeDiagramSelection =
    typeof window === 'undefined'
      ? useProjectStore.getState().activeDiagramSelection
      : storeActiveDiagramSelection;
  const storePureMermaidPendingWarning = useProjectStore(
    (s) => s.pureMermaidPendingWarning
  );
  const pureMermaidPendingWarning =
    typeof window === 'undefined'
      ? useProjectStore.getState().pureMermaidPendingWarning
      : storePureMermaidPendingWarning;
  const pendingOutOfScopeSet = useMemo(() => {
    if (
      !pureMermaidPendingWarning ||
      pureMermaidPendingWarning.diagramId !== diagramId
    ) {
      return new Set<string>();
    }
    return new Set(pureMermaidPendingWarning.outOfScopeNodeIds);
  }, [pureMermaidPendingWarning, diagramId]);
  const setActiveDiagramSelection = useProjectStore((s) => s.setActiveDiagramSelection);
  const addDiagramInnerNode = useProjectStore((s) => s.addDiagramInnerNode);
  const updateDiagramInnerNode = useProjectStore((s) => s.updateDiagramInnerNode);
  const moveDiagramInnerNodes = useProjectStore((s) => s.moveDiagramInnerNodes);
  const addDiagramInnerEdge = useProjectStore((s) => s.addDiagramInnerEdge);
  const defaultEdgeRoutingType = useProjectStore(
    (s) => s.defaultEdgeRoutingType || 'smoothstep'
  );

  const [localPanViewport, setLocalPanViewport] = useState<DiagramViewport | null>(null);
  const [connectorSourceId, setConnectorSourceId] = useState<string | null>(null);
  const [dragOverrides, setDragOverrides] = useState<Record<string, Point> | null>(null);
  const [innerGuides, setInnerGuides] = useState<AlignmentGuide[]>([]);
  const [editingInnerId, setEditingInnerId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);

  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    latestVp: DiagramViewport;
  } | null>(null);

  const vp = localPanViewport ?? doc.viewport ?? { x: 0, y: 0, zoom: 1 };
  const isEditingMode = doc.mode !== 'reading';

  const selectionBelongsHere = Boolean(
    activeDiagramSelection &&
      activeDiagramSelection.diagramPath[activeDiagramSelection.diagramPath.length - 1] ===
        diagramId
  );

  const selectedNodeIdSet = useMemo(
    () =>
      new Set(selectionBelongsHere ? activeDiagramSelection?.nodeIds || [] : []),
    [selectionBelongsHere, activeDiagramSelection]
  );

  const selectedEdgeIdSet = useMemo(
    () =>
      new Set(selectionBelongsHere ? activeDiagramSelection?.edgeIds || [] : []),
    [selectionBelongsHere, activeDiagramSelection]
  );

  useEffect(() => {
    if (
      isEditingMode &&
      selectionBelongsHere &&
      activeDiagramSelection?.editingItemId &&
      activeDiagramSelection.editingItemId !== editingInnerId
    ) {
      const target = doc.nodes.find((n) => n.id === activeDiagramSelection.editingItemId);
      if (target) {
        setEditingInnerId(target.id);
        setEditingDraft(
          activeDiagramSelection.editingInitialValue ?? target.data?.label ?? ''
        );
      }
    }
  }, [isEditingMode, selectionBelongsHere, activeDiagramSelection, doc.nodes, editingInnerId]);

  useEffect(() => {
    if (editingInnerId && editInputRef.current) {
      editInputRef.current.focus({ preventScroll: true });
      editInputRef.current.select();
    }
  }, [editingInnerId]);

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

  const toWorldPoint = (clientX: number, clientY: number): Point => {
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return { x: 40, y: 40 };
    return {
      x: (clientX - rect.left - vp.x) / (vp.zoom || 1),
      y: (clientY - rect.top - vp.y) / (vp.zoom || 1),
    };
  };

  const commitInnerEdit = () => {
    if (!editingInnerId) return;
    if (isEditingMode) {
      updateDiagramInnerNode(diagramId, editingInnerId, {
        data: { label: editingDraft },
      });
    }
    setEditingInnerId(null);
    if (selectionBelongsHere && activeDiagramSelection) {
      setActiveDiagramSelection({
        ...activeDiagramSelection,
        editingItemId: null,
        editingInitialValue: null,
      });
    }
  };

  const handleViewportMouseDown = (e: React.MouseEvent) => {
    const isMiddleOrRight = e.button === 1 || e.button === 2;
    const isLeftReadingPan = e.button === 0 && doc.mode === 'reading';

    if (isMiddleOrRight || isLeftReadingPan) {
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
      return;
    }

    if (e.button === 0 && isEditingMode) {
      e.stopPropagation();
      if (CREATABLE_INNER_TOOLS.has(toolMode)) {
        const worldPos = toWorldPoint(e.clientX, e.clientY);
        const mappedType = toolMode === 'draw' ? 'freehand' : toolMode;
        const shapeType = useProjectStore.getState().lastCreatedShapeType || 'rounded';
        addDiagramInnerNode(diagramId, {
          type: mappedType as NeuroNode['type'],
          position: worldPos,
          data:
            mappedType === 'shape'
              ? { label: 'New Node', shapeType }
              : mappedType === 'freehand'
              ? {
                  label: '',
                  freehandPoints: [
                    { x: 10, y: 50 },
                    { x: 60, y: 20 },
                    { x: 120, y: 60 },
                  ],
                }
              : undefined,
        });
        setToolMode('select');
        return;
      }

      setConnectorSourceId(null);
      setActiveDiagramSelection({
        diagramPath: [diagramId],
        nodeIds: [],
        edgeIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
    }
  };

  const handleInnerNodeMouseDown = (e: React.MouseEvent, innerNode: NeuroNode) => {
    if (!isEditingMode || e.button !== 0) return;
    e.stopPropagation();

    if (toolMode === 'connect') {
      if (!connectorSourceId) {
        setConnectorSourceId(innerNode.id);
      } else if (connectorSourceId !== innerNode.id) {
        addDiagramInnerEdge(diagramId, {
          source: connectorSourceId,
          target: innerNode.id,
          type: defaultEdgeRoutingType,
          data: { routingType: defaultEdgeRoutingType, arrowEnd: true },
        });
        setConnectorSourceId(null);
        setToolMode('select');
      }
      return;
    }

    const gid = innerNode.groupId || innerNode.data?.groupId;
    const groupMembers = gid
      ? doc.nodes
          .filter((n) => (n.groupId || n.data?.groupId) === gid)
          .map((n) => n.id)
      : [innerNode.id];

    let nextSelectedIds: string[];
    if (e.shiftKey) {
      const base = new Set(selectedNodeIdSet);
      if (base.has(innerNode.id)) {
        for (const m of groupMembers) base.delete(m);
      } else {
        for (const m of groupMembers) base.add(m);
      }
      nextSelectedIds = Array.from(base);
    } else if (selectedNodeIdSet.has(innerNode.id)) {
      nextSelectedIds = Array.from(selectedNodeIdSet);
    } else {
      nextSelectedIds = groupMembers;
    }

    setActiveDiagramSelection({
      diagramPath: [diagramId],
      nodeIds: nextSelectedIds,
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
    });

    const movableIds = nextSelectedIds.filter((nid) => {
      const n = doc.nodes.find((item) => item.id === nid);
      return n && !n.locked && !n.data?.locked;
    });
    if (movableIds.length === 0) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origPositions = new Map<string, Point>();
    for (const nid of movableIds) {
      const n = doc.nodes.find((item) => item.id === nid);
      if (n) origPositions.set(nid, { ...n.position });
    }
    const primaryOrig = origPositions.get(innerNode.id);
    const otherRects = doc.nodes
      .filter((n) => !movableIds.includes(n.id))
      .map((n) => ({
        id: n.id,
        x: n.position.x,
        y: n.position.y,
        width: n.width ?? 160,
        height: n.height ?? 60,
      }));

    let latestOverrides: Record<string, Point> | null = null;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startClientX) / (vp.zoom || 1);
      const dy = (ev.clientY - startClientY) / (vp.zoom || 1);
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;

      let snapDx = dx;
      let snapDy = dy;
      if (primaryOrig) {
        const snap = computeDragSnap(
          {
            id: innerNode.id,
            x: primaryOrig.x + dx,
            y: primaryOrig.y + dy,
            width: innerNode.width ?? 160,
            height: innerNode.height ?? 60,
          },
          otherRects,
          { snapToObjects: true, snapToGrid: false }
        );
        snapDx = snap.x - primaryOrig.x;
        snapDy = snap.y - primaryOrig.y;
        setInnerGuides(snap.guides);
      }

      const nextOverrides: Record<string, Point> = {};
      for (const [nid, orig] of origPositions.entries()) {
        nextOverrides[nid] = { x: orig.x + snapDx, y: orig.y + snapDy };
      }
      latestOverrides = nextOverrides;
      setDragOverrides(nextOverrides);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragOverrides(null);
      setInnerGuides([]);
      if (moved && latestOverrides) {
        moveDiagramInnerNodes(
          diagramId,
          Object.entries(latestOverrides).map(([id, position]) => ({ id, position }))
        );
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      ref={viewportRef}
      data-diagram-viewport="true"
      onMouseDown={handleViewportMouseDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{ width: frameWidth, height: frameHeight }}
      className={`nodrag nopan relative w-full h-full overflow-hidden select-none ${
        doc.mode === 'reading'
          ? 'cursor-grab active:cursor-grabbing'
          : CREATABLE_INNER_TOOLS.has(toolMode) || toolMode === 'connect'
          ? 'cursor-crosshair'
          : 'cursor-default'
      }`}
    >
      <div
        data-diagram-world="true"
        style={{
          transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute top-0 left-0 w-full h-full"
      >
        {(doc.edges.length > 0 || innerGuides.length > 0) && (
          <svg
            className="absolute top-0 left-0 overflow-visible pointer-events-none"
            width={1}
            height={1}
          >
            <defs>
              <marker
                id={`diagram-arrow-${diagramId}`}
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill={isDark ? '#818cf8' : '#4f46e5'} />
              </marker>
            </defs>
            {doc.edges.map((edge: NeuroEdge) => {
              const srcRaw = doc.nodes.find((n) => n.id === edge.source);
              const tgtRaw = doc.nodes.find((n) => n.id === edge.target);
              if (!srcRaw || !tgtRaw) return null;
              const src = dragOverrides?.[srcRaw.id]
                ? { ...srcRaw, position: dragOverrides[srcRaw.id] }
                : srcRaw;
              const tgt = dragOverrides?.[tgtRaw.id]
                ? { ...tgtRaw, position: dragOverrides[tgtRaw.id] }
                : tgtRaw;
              const { d } = computeInnerEdgeSvgPath(
                src,
                tgt,
                edge.data?.routingType || doc.connectorRouting
              );
              const isEdgeSelected = selectedEdgeIdSet.has(edge.id);
              return (
                <path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke={isEdgeSelected ? '#06b6d4' : isDark ? '#818cf8' : '#4f46e5'}
                  strokeWidth={isEdgeSelected ? 2.5 : 1.75}
                  markerEnd={`url(#diagram-arrow-${diagramId})`}
                  className={isEditingMode ? 'pointer-events-auto cursor-pointer' : ''}
                  onMouseDown={(e) => {
                    if (!isEditingMode) return;
                    e.stopPropagation();
                    setActiveDiagramSelection({
                      diagramPath: [diagramId],
                      nodeIds: [],
                      edgeIds: [edge.id],
                      editingItemId: null,
                    });
                  }}
                />
              );
            })}
            {innerGuides.map((g, idx) =>
              g.orientation === 'vertical' ? (
                <line
                  key={`vg-${idx}`}
                  x1={g.position}
                  y1={g.start}
                  x2={g.position}
                  y2={g.end}
                  stroke="#06b6d4"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              ) : (
                <line
                  key={`hg-${idx}`}
                  x1={g.start}
                  y1={g.position}
                  x2={g.end}
                  y2={g.position}
                  stroke="#06b6d4"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              )
            )}
          </svg>
        )}

        {doc.nodes.map((innerNode) => {
          const pos = dragOverrides?.[innerNode.id] ?? innerNode.position;
          const w = innerNode.width ?? 160;
          const h = innerNode.height ?? 60;
          const isSelected = selectedNodeIdSet.has(innerNode.id);
          const isOutOfScopeHighlighted = pendingOutOfScopeSet.has(innerNode.id);
          const isLocked = Boolean(innerNode.locked || innerNode.data?.locked);
          const isEditingThis = editingInnerId === innerNode.id;
          const isText = innerNode.type === 'text';
          const isFrame = innerNode.type === 'frame';
          const isLine = innerNode.type === 'line';
          const isFreehand = innerNode.type === 'freehand';
          const bg =
            innerNode.data?.backgroundColor &&
            innerNode.data.backgroundColor !== 'transparent'
              ? innerNode.data.backgroundColor
              : isText || isLine || isFreehand
              ? 'transparent'
              : isFrame
              ? isDark
                ? 'rgba(15, 23, 42, 0.35)'
                : 'rgba(248, 250, 252, 0.7)'
              : isDark
              ? '#1e293b'
              : '#ffffff';
          const border =
            innerNode.data?.borderColor &&
            innerNode.data.borderColor !== 'transparent'
              ? innerNode.data.borderColor
              : isText || isLine || isFreehand
              ? 'transparent'
              : isDark
              ? '#475569'
              : '#94a3b8';
          const textColor =
            innerNode.data?.color || (isDark ? '#f8fafc' : '#0f172a');
          const shapeType = innerNode.data?.shapeType || 'rounded';

          return (
            <div
              key={innerNode.id}
              data-testid={`diagram-inner-node-${innerNode.id}`}
              data-out-of-scope-highlight={isOutOfScopeHighlighted ? 'true' : undefined}
              onMouseDown={(e) => handleInnerNodeMouseDown(e, innerNode)}
              onDoubleClick={(e) => {
                if (!isEditingMode || isLocked) return;
                e.stopPropagation();
                if (
                  innerNode.type !== 'diagram' &&
                  innerNode.type !== 'mindmap' &&
                  innerNode.type !== 'image' &&
                  innerNode.type !== 'line'
                ) {
                  setEditingInnerId(innerNode.id);
                  setEditingDraft(innerNode.data?.label || '');
                }
              }}
              style={{
                position: 'absolute',
                left: pos.x,
                top: pos.y,
                width: w,
                height: h,
                backgroundColor: bg,
                borderColor: isOutOfScopeHighlighted
                  ? '#f59e0b'
                  : isSelected
                  ? '#06b6d4'
                  : border,
                borderWidth: isOutOfScopeHighlighted || isSelected ? 2 : innerNode.data?.borderWidth ?? (isText || isLine || isFreehand ? 0 : 1.5),
                borderStyle: isFrame ? 'dashed' : 'solid',
                color: textColor,
                borderRadius:
                  shapeType === 'circle' || shapeType === 'pill'
                    ? '9999px'
                    : shapeType === 'rectangle'
                    ? '2px'
                    : '8px',
              }}
              className={`flex items-center justify-center px-2 text-xs font-medium ${
                isEditingMode
                  ? 'pointer-events-auto cursor-pointer'
                  : 'pointer-events-none'
              } ${
                isOutOfScopeHighlighted
                  ? 'ring-2 ring-amber-400 shadow-lg shadow-amber-500/30 animate-pulse'
                  : isSelected
                  ? 'ring-2 ring-cyan-400/60 shadow-md'
                  : 'shadow-sm'
              } ${
                connectorSourceId === innerNode.id ? 'ring-2 ring-indigo-500' : ''
              }`}
            >
              {isLine ? (
                <div
                  className="w-full h-0.5"
                  style={{ backgroundColor: border !== 'transparent' ? border : '#64748b' }}
                />
              ) : isFreehand ? (
                <svg className="w-full h-full overflow-visible" viewBox={`0 0 ${w} ${h}`}>
                  <polyline
                    fill="none"
                    stroke={textColor}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={(innerNode.data?.freehandPoints || [
                      { x: 10, y: h * 0.6 },
                      { x: w * 0.5, y: h * 0.25 },
                      { x: w - 10, y: h * 0.6 },
                    ])
                      .map((p) => `${p.x},${p.y}`)
                      .join(' ')}
                  />
                </svg>
              ) : isEditingThis ? (
                <input
                  ref={editInputRef}
                  value={editingDraft}
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) => setEditingDraft(e.target.value)}
                  onBlur={commitInnerEdit}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitInnerEdit();
                    if (e.key === 'Escape') setEditingInnerId(null);
                  }}
                  className={`w-full text-center text-xs px-1 py-0.5 rounded border outline-none ${
                    isDark
                      ? 'bg-slate-950 border-cyan-500 text-white'
                      : 'bg-white border-cyan-500 text-slate-900'
                  }`}
                />
              ) : (
                <span className="truncate">{innerNode.data?.label || ''}</span>
              )}
              {isLocked && (
                <Lock className="w-2.5 h-2.5 text-amber-500 absolute top-1 right-1" />
              )}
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
  const setDiagramMode = useProjectStore((s) => s.setDiagramMode);
  const setFocusedDiagramId = useProjectStore((s) => s.setFocusedDiagramId);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const setActiveDiagramSelection = useProjectStore((s) => s.setActiveDiagramSelection);
  const storeActiveDiagramSelection = useProjectStore((s) => s.activeDiagramSelection);
  const activeDiagramSelection =
    typeof window === 'undefined'
      ? useProjectStore.getState().activeDiagramSelection
      : storeActiveDiagramSelection;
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

  const selectionBelongsHere = Boolean(
    activeDiagramSelection &&
      activeDiagramSelection.diagramPath[activeDiagramSelection.diagramPath.length - 1] ===
        id
  );
  const innerSelectedNodeIds = selectionBelongsHere
    ? activeDiagramSelection?.nodeIds || []
    : [];
  const innerSelectedEdgeIds = selectionBelongsHere
    ? activeDiagramSelection?.edgeIds || []
    : [];
  const hasInnerSelection =
    doc.mode !== 'reading' &&
    (innerSelectedNodeIds.length > 0 || innerSelectedEdgeIds.length > 0);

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
    setActiveDiagramSelection(null);
    if (useProjectStore.getState().selectionFilter.diagram ?? true) {
      setSelectedNodes([id]);
    }
  };

  const handleFitView = (e: React.MouseEvent) => {
    e.stopPropagation();
    fitDiagramViewport(id, W, viewportHeight);
  };

  const handleToggleMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDiagramMode(id, doc.mode === 'reading' ? 'editing' : 'reading');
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

      {showPageActionBar &&
        isOuterSelected &&
        selectedNodeCount <= 1 &&
        !hasInnerSelection && <NodeFloatingActionBar nodeId={id} />}

      {hasInnerSelection && (
        <DiagramInnerFloatingActionBar
          diagramId={id}
          doc={doc}
          selectedNodeIds={innerSelectedNodeIds}
          selectedEdgeIds={innerSelectedEdgeIds}
          isDark={isDark}
        />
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
          <DiagramAutoLayoutControls
            diagramPath={[id]}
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
                ? 'Reading Mode (Click to switch to Editing)'
                : 'Editing Mode (Click to switch to Reading)'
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
                <span>Reading</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </>
            )}
          </button>

          <DiagramMermaidControls
            diagramPath={[id]}
            doc={doc}
            isDark={isDark}
            variant="page"
          />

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

      <div className="nodrag nopan flex-1 min-h-0 overflow-hidden rounded-b-2xl flex flex-row">
        <div className="flex-1 min-w-0 min-h-0 h-full">
          <DiagramViewportCanvas
            diagramId={id}
            doc={doc}
            frameWidth={doc.mermaidPanelOpen ? Math.max(160, W - 280) : W}
            frameHeight={viewportHeight}
            isDark={isDark}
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

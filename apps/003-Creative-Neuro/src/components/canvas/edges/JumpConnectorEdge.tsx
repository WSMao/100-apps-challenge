/**
 * Creative-Neuro Canvas Subsystem - Custom Jump Connector Edge
 * Path: src/components/canvas/edges/JumpConnectorEdge.tsx
 *
 * Implements:
 * - 2D vector cross-product line jump arc calculation (R = 6px)
 * - Deterministic crossing priority (horizontal over vertical, edge ID tie-break)
 * - Multi-crossing t-sorting and overlap suppression
 * - EdgeLabelRenderer for inline edge labels
 * - Selection highlighting and custom styling
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  type EdgeProps,
  useEdges,
  useNodes,
  useReactFlow,
  useViewport,
  getSmoothStepPath,
  getBezierPath,
  getStraightPath,
} from '@xyflow/react';
import type {
  ConnectorLabelPlacement,
  NeuroEdge,
  NeuroEdgeData,
  NodeStyle,
  PerimeterAnchor,
  Point,
} from '../../../types/index.ts';
import {
  GraphRoutingEngine,
  computeSmartLabelPosition,
  computeLabelPositionWithPlacement,
  estimateConnectorLabelSize,
  projectPointOntoPolyline,
  sampleEdgePolyline,
  buildConnectorGeometryPath,
  evaluatePolylineAtT,
  updateSmoothstepSegment,
  getConnectorControlHandles,
  resolvePerimeterAnchorPoint,
  projectPointToNodePerimeter,
  computeJumpArcsForPolyline,
  buildPolylineJumpSvgPath,
  type JumpArcData,
  type LeafRect,
  type HandleSide,
} from '../../../engine/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { clampFontSize, verticalAlignToFlex } from '../nodes/nodeStyleUtils.ts';
import { useDraggableFloatingBar } from '../hooks/useDraggableFloatingBar.ts';
import { EdgeFloatingActionBar } from './EdgeFloatingActionBar.tsx';

const DraggableEdgeFloatingBar: React.FC<{
  anchor: Point;
  edgeId: string;
  edgeIds?: string[];
}> = ({ anchor, edgeId, edgeIds }) => {
  const { zoom } = useViewport();
  const { currentPos, onDragHandleMouseDown } = useDraggableFloatingBar({
    anchor,
    zoom,
  });

  return (
    <div
      style={{
        position: 'absolute',
        transform: `translate(-50%, -100%) translate(${currentPos.x}px, ${currentPos.y - 10}px)`,
        pointerEvents: 'all',
        zIndex: 999999,
      }}
    >
      <EdgeFloatingActionBar
        edgeId={edgeId}
        edgeIds={edgeIds}
        onDragHandleMouseDown={onDragHandleMouseDown}
      />
    </div>
  );
};

export type { JumpArcData };

const SIDE_TO_POSITION: Record<HandleSide, Position> = {
  top: Position.Top,
  right: Position.Right,
  bottom: Position.Bottom,
  left: Position.Left,
};

const POSITION_TO_SIDE: Record<Position, HandleSide> = {
  [Position.Top]: 'top',
  [Position.Right]: 'right',
  [Position.Bottom]: 'bottom',
  [Position.Left]: 'left',
};

const sideToPos = (side?: HandleSide): Position =>
  side ? SIDE_TO_POSITION[side] : Position.Bottom;

const posToSide = (pos?: Position): HandleSide =>
  pos ? POSITION_TO_SIDE[pos] : 'bottom';

const handleToSide = (
  handleId?: string | null,
  fallback: HandleSide = 'bottom'
): HandleSide => {
  const clean = handleId?.replace('-plus', '') as HandleSide | undefined;
  return clean && clean in SIDE_TO_POSITION ? clean : fallback;
};

export interface ConnectorLabelOverlayProps {
  edgeId: string;
  label: string;
  x: number;
  y: number;
  placement: ConnectorLabelPlacement;
  labelStyle?: NodeStyle;
  isDark: boolean;
  isEditing: boolean;
  isDragging?: boolean;
  onStartEdit: () => void;
  onCommitEdit: (nextLabel: string) => void;
  onCancelEdit: () => void;
  onSelectEdge: (e: React.MouseEvent) => void;
  onMouseDownDrag: (e: React.MouseEvent) => void;
  onMeasureSize?: (size: { width: number; height: number }) => void;
}

export const ConnectorLabelOverlay: React.FC<ConnectorLabelOverlayProps> = ({
  edgeId,
  label,
  x,
  y,
  placement,
  labelStyle = {},
  isDark,
  isEditing,
  isDragging = false,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onSelectEdge,
  onMouseDownDrag,
  onMeasureSize,
}) => {
  const [draft, setDraft] = useState(label);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const labelBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = labelBoxRef.current;
    if (!el || !onMeasureSize || isEditing || !label) return;
    let rafId: number | null = null;
    const report = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) {
        onMeasureSize({ width: w, height: h });
      }
    };
    const scheduleReport = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        report();
      });
    };
    scheduleReport();
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
      };
    }
    const ro = new ResizeObserver(scheduleReport);
    ro.observe(el);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [label, labelStyle?.fontSize, isEditing, onMeasureSize]);

  useEffect(() => {
    if (isEditing) {
      setDraft(label);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isEditing, label]);

  const isMasked = placement === 'on-line';
  const fontSize = clampFontSize(labelStyle.fontSize ?? 11, 11);
  const color = labelStyle.color || (isDark ? '#e2e8f0' : '#1e293b');
  const defaultMaskBg = isDark ? '#0f172a' : '#f8fafc';
  const backgroundColor =
    labelStyle.backgroundColor || (isMasked ? defaultMaskBg : 'transparent');
  const textAlign = labelStyle.textAlign || 'center';
  const verticalAlign = labelStyle.verticalAlign || 'middle';

  if (isEditing) {
    return (
      <div
        style={{
          position: 'absolute',
          transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
          pointerEvents: 'all',
          zIndex: 100000,
        }}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          value={draft}
          placeholder="Label..."
          data-testid={`edge-label-input-${edgeId}`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => onCommitEdit(draft)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              onCommitEdit(draft);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancelEdit();
            }
          }}
          style={{
            fontSize: `${fontSize}px`,
            color,
            backgroundColor: labelStyle.backgroundColor || defaultMaskBg,
            textAlign,
          }}
          className={`px-2 py-0.5 rounded border outline-none min-w-[80px] max-w-[260px] shadow-md ${
            isDark ? 'border-cyan-400' : 'border-indigo-500'
          }`}
        />
      </div>
    );
  }

  if (!label) return null;

  return (
    <div
      ref={labelBoxRef}
      data-testid={`edge-label-${edgeId}`}
      data-label-placement={placement}
      data-label-masked={isMasked ? 'true' : 'false'}
      style={{
        position: 'absolute',
        transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
        pointerEvents: 'all',
        zIndex: 2000,
        fontSize: `${fontSize}px`,
        color,
        backgroundColor,
        textAlign,
        display: 'flex',
        alignItems: verticalAlignToFlex(verticalAlign),
        justifyContent:
          textAlign === 'left'
            ? 'flex-start'
            : textAlign === 'right'
            ? 'flex-end'
            : 'center',
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        onMouseDownDrag(e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelectEdge(e);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit();
      }}
      className={`nodrag nopan px-2 py-0.5 rounded font-medium select-none whitespace-pre-line max-w-[260px] leading-snug transition-colors ${
        isDragging ? 'cursor-grabbing ring-2 ring-cyan-400' : 'cursor-grab'
      } ${
        labelStyle.backgroundColor === 'transparent'
          ? ''
          : isMasked
          ? isDark
            ? 'border border-slate-700/60 shadow-sm'
            : 'border border-slate-300/70 shadow-sm'
          : labelStyle.backgroundColor
          ? 'shadow-sm'
          : ''
      }`}
    >
      {label}
    </div>
  );
};

export function JumpConnectorEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  style = {},
  markerEnd,
  markerStart,
  label,
  data: rawData,
}: EdgeProps) {
  const data = rawData as unknown as NeuroEdge['data'];
  const allEdges = useEdges();
  const allNodes = useNodes();
  const rf = useReactFlow();
  const isInStore = useProjectStore((s) => Boolean(s.edges[id]));
  const storeSelectedEdgeIds = useProjectStore((s) => s.selectedEdgeIds);
  const storeSelectedNodeIds = useProjectStore((s) => s.selectedNodeIds);
  const storeEditingEdgeId = useProjectStore((s) => s.editingEdgeId);
  const setEditingEdgeId = useProjectStore((s) => s.setEditingEdgeId);
  const updateEdgeData = useProjectStore((s) => s.updateEdgeData);
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';

  const [localIsEditing, setLocalIsEditing] = useState(false);
  const [dragT, setDragT] = useState<number | null>(null);
  const [measuredLabelSize, setMeasuredLabelSize] = useState<{ width: number; height: number } | null>(null);
  const handleMeasureLabelSize = useCallback((nextSize: { width: number; height: number }) => {
    setMeasuredLabelSize((prev) =>
      prev && Math.abs(prev.width - nextSize.width) < 1 && Math.abs(prev.height - nextSize.height) < 1
        ? prev
        : nextSize
    );
  }, []);
  const isEditing = isInStore ? storeEditingEdgeId === id : localIsEditing;

  const effectiveSelectedEdgeIds = isInStore
    ? storeSelectedEdgeIds
    : allEdges.filter((e) => e.selected).map((e) => e.id);
  const effectiveSelectedNodeIds = isInStore
    ? storeSelectedNodeIds
    : allNodes.filter((n) => n.selected).map((n) => n.id);

  const isSelectedInStore = storeSelectedEdgeIds.includes(id);
  const isEdgeSelected = Boolean(selected || isSelectedInStore);
  const isMultiEdge = effectiveSelectedEdgeIds.length > 1;
  const activeMenuEdgeId = isMultiEdge
    ? effectiveSelectedEdgeIds[effectiveSelectedEdgeIds.length - 1]
    : id;
  const hasMultiNodeSelection = effectiveSelectedNodeIds.length > 1;
  const shouldShowActionBar =
    isEdgeSelected &&
    (!isMultiEdge || id === activeMenuEdgeId) &&
    !hasMultiNodeSelection;

  const jumpRadius = data?.strokeWidth ? Math.max(6, data.strokeWidth * 2.5) : 6;
  const pageLineJump = useProjectStore((s) => s.pages[s.activePageId]?.lineJump ?? true);
  const diagramLineJump = useProjectStore((s) =>
    s.focusedDiagramId ? s.nodes[s.focusedDiagramId]?.data?.lineJump : undefined
  );
  const isJumpEnabled = isInStore
    ? pageLineJump
    : (diagramLineJump ?? data?.jumpArc ?? true);
  const rawRouting = data?.routingType || 'smoothstep';
  const routingType: 'smoothstep' | 'bezier' | 'straight' =
    (rawRouting as string) === 'jump'
      ? 'straight'
      : (rawRouting as 'smoothstep' | 'bezier' | 'straight');

  // Build quick lookup for node centers/handles to resolve other edges' endpoints (resolving parentId relative coordinates)
  const nodeMap = useMemo(() => {
    const rawMap = new Map(allNodes.map((n) => [n.id, n]));
    const map = new Map<
      string,
      { x: number; y: number; width: number; height: number }
    >();
    for (const n of allNodes) {
      let absX = n.position.x;
      let absY = n.position.y;
      let currParent = n.parentId;
      const seen = new Set<string>();
      while (currParent && !seen.has(currParent)) {
        seen.add(currParent);
        const parent = rawMap.get(currParent);
        if (!parent) break;
        absX += parent.position.x;
        absY += parent.position.y;
        currParent = parent.parentId;
      }
      map.set(n.id, {
        x: absX,
        y: absY,
        width: n.width ?? n.measured?.width ?? 160,
        height: n.height ?? n.measured?.height ?? 60,
      });
    }
    return map;
  }, [allNodes]);

  // Helper to commit edge data updates to store or local React Flow state
  const commitEdgeDataPatch = useCallback(
    (patch: Partial<NeuroEdgeData>) => {
      const store = useProjectStore.getState();
      if (store.edges[id]) {
        store.updateEdgeData(id, patch);
      } else {
        rf.setEdges((eds) =>
          eds.map((edge) =>
            edge.id === id
              ? { ...edge, data: { ...(edge.data as Record<string, unknown> | undefined), ...patch } }
              : edge
          )
        );
      }
    },
    [id, rf]
  );

  // Generic mouse drag helper in React Flow coordinate space
  const startFlowDrag = useCallback(
    (
      e: React.MouseEvent<Element>,
      onMove: (flowPt: Point, startFlowPt: Point) => void
    ) => {
      e.stopPropagation();
      e.preventDefault();
      const startFlowPt = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });

      const handleMouseMove = (ev: MouseEvent) => {
        const flowPt = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
        onMove(flowPt, startFlowPt);
      };

      const handleMouseUp = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [rf]
  );

  const srcRect = nodeMap.get(source);
  const tgtRect = nodeMap.get(target);
  const effSource: Point =
    data?.sourceAnchor && srcRect
      ? resolvePerimeterAnchorPoint(srcRect, data.sourceAnchor)
      : { x: sourceX, y: sourceY };
  const effTarget: Point =
    data?.targetAnchor && tgtRect
      ? resolvePerimeterAnchorPoint(tgtRect, data.targetAnchor)
      : { x: targetX, y: targetY };
  const effSourcePos: Position = data?.sourceAnchor
    ? sideToPos(data.sourceAnchor.side)
    : sourcePosition;
  const effTargetPos: Position = data?.targetAnchor
    ? sideToPos(data.targetAnchor.side)
    : targetPosition;
  const effSourceSide = posToSide(effSourcePos);
  const effTargetSide = posToSide(effTargetPos);

  // Helper to resolve handle coordinates of another edge (respecting custom perimeter anchors)
  const getHandlePoint = (
    nodeId: string,
    handleId?: string | null,
    defaultSide: 'top' | 'right' | 'bottom' | 'left' = 'bottom',
    anchor?: PerimeterAnchor
  ): Point | null => {
    const n = nodeMap.get(nodeId);
    if (!n) return null;
    if (anchor) {
      return resolvePerimeterAnchorPoint(n, anchor);
    }
    const side = handleToSide(handleId, defaultSide);
    switch (side) {
      case 'top':
        return { x: n.x + n.width / 2, y: n.y };
      case 'bottom':
        return { x: n.x + n.width / 2, y: n.y + n.height };
      case 'left':
        return { x: n.x, y: n.y + n.height / 2 };
      case 'right':
        return { x: n.x + n.width, y: n.y + n.height / 2 };
      default:
        return { x: n.x + n.width / 2, y: n.y + n.height / 2 };
    }
  };

  const obstacleRects = useMemo(() => {
    const rects: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (const n of allNodes) {
      if (n.type === 'frame') continue;
      const b = nodeMap.get(n.id);
      if (b) rects.push({ x: b.x, y: b.y, width: b.width, height: b.height });
    }
    return rects;
  }, [allNodes, nodeMap]);

  // Compute edge path according to routingType and custom geometry
  const { path: edgePath, labelX, labelY, polyline, barAnchor } = useMemo(() => {
    const p1: Point = effSource;
    const p2: Point = effTarget;

    // Smart label placement that avoids leaf nodes and other edge labels across all routing types
    let midX = (p1.x + p2.x) / 2;
    let midY = (p1.y + p2.y) / 2;
    const hasLabel = Boolean(label || data?.label);

    const myPolyline = sampleEdgePolyline({
      p1,
      p2,
      sourceSide: effSourceSide,
      targetSide: effTargetSide,
      routingType,
      geometry: data?.geometry,
      obstacles: obstacleRects,
    });
    const anchorPt = evaluatePolylineAtT(myPolyline, 0.5).point;

    const effectiveT =
      dragT !== null
        ? dragT
        : typeof data?.labelT === 'number'
        ? Math.min(1, Math.max(0, data.labelT))
        : 0.5;
    const labelPlacement = data?.labelPlacement || 'on-line';
    const labelFontSize = clampFontSize(data?.labelStyle?.fontSize ?? 11, 11);
    const hasCustomLabelPos =
      dragT !== null ||
      typeof data?.labelT === 'number' ||
      Boolean(data?.labelPlacement) ||
      isEditing;

    if (hasCustomLabelPos) {
      const labelText = typeof label === 'string' ? label : data?.label || '';
      const effectiveLabelSize =
        measuredLabelSize ?? estimateConnectorLabelSize(labelText, labelFontSize);
      const placed = computeLabelPositionWithPlacement(
        myPolyline,
        effectiveT,
        labelPlacement,
        { ...effectiveLabelSize, gap: 10 }
      );
      midX = placed.x;
      midY = placed.y;
    } else if (hasLabel) {
      if (routingType === 'smoothstep' || routingType === 'bezier') {
        midX = anchorPt.x;
        midY = anchorPt.y;
      } else {
        const leafRects: LeafRect[] = [];
        for (const n of allNodes) {
          if (n.type === 'frame') continue;
          const b = nodeMap.get(n.id);
          if (b) {
            leafRects.push({ x: b.x, y: b.y, w: b.width, h: b.height });
          }
        }

        const labelPt = computeSmartLabelPosition({
          p1,
          p2,
          edgeId: id,
          allEdges,
          leafRects,
          getHandlePoint,
        });
        midX = labelPt.x;
        midY = labelPt.y;
      }
    }

    if (isJumpEnabled) {

      const otherPolylines: Array<{ id: string; points: Point[] }> = [];
      for (const other of allEdges) {
        if (other.id === id) continue;
        const otherData = other.data as NeuroEdge['data'] | undefined;
        const q1 = getHandlePoint(other.source, other.sourceHandle, 'bottom', otherData?.sourceAnchor);
        const q2 = getHandlePoint(other.target, other.targetHandle, 'top', otherData?.targetAnchor);
        if (!q1 || !q2) continue;
        const otherRaw = otherData?.routingType || (other.type !== 'jump' && other.type !== 'default' ? other.type : undefined) || 'smoothstep';
        const otherRouting = otherRaw === 'jump' ? 'straight' : otherRaw;
        otherPolylines.push({
          id: other.id,
          points: sampleEdgePolyline({
            p1: q1,
            p2: q2,
            sourceSide: otherData?.sourceAnchor?.side ?? handleToSide(other.sourceHandle, 'bottom'),
            targetSide: otherData?.targetAnchor?.side ?? handleToSide(other.targetHandle, 'top'),
            routingType: otherRouting,
            geometry: otherData?.geometry,
            obstacles: obstacleRects,
          }),
        });
      }

      const segmentJumps = computeJumpArcsForPolyline(
        id,
        myPolyline,
        otherPolylines,
        jumpRadius
      );

      if (segmentJumps.size > 0) {
        return {
          path: buildPolylineJumpSvgPath(myPolyline, segmentJumps),
          labelX: midX,
          labelY: midY,
          polyline: myPolyline,
          barAnchor: anchorPt,
        };
      }
    }

    const customGeo = buildConnectorGeometryPath({
      p1,
      p2,
      sourceSide: effSourceSide,
      targetSide: effTargetSide,
      routingType,
      geometry: data?.geometry,
      borderRadius: 4,
      obstacles: obstacleRects,
    });
    if (customGeo.path) {
      return {
        path: customGeo.path,
        labelX: midX,
        labelY: midY,
        polyline: customGeo.polyline,
        barAnchor: anchorPt,
      };
    }

    // 1. Smoothstep (Orthogonal Step Line)
    if (routingType === 'smoothstep') {
      const [path] = getSmoothStepPath({
        sourceX: p1.x,
        sourceY: p1.y,
        sourcePosition: effSourcePos,
        targetX: p2.x,
        targetY: p2.y,
        targetPosition: effTargetPos,
        borderRadius: 4,
      });
      return { path, labelX: midX, labelY: midY, polyline: myPolyline, barAnchor: anchorPt };
    }

    // 2. Bezier (Curved Smooth Line)
    if (routingType === 'bezier') {
      const [path] = getBezierPath({
        sourceX: p1.x,
        sourceY: p1.y,
        sourcePosition: effSourcePos,
        targetX: p2.x,
        targetY: p2.y,
        targetPosition: effTargetPos,
      });
      return { path, labelX: midX, labelY: midY, polyline: myPolyline, barAnchor: anchorPt };
    }

    // 3. Straight Line
    const [path] = getStraightPath({
      sourceX: p1.x,
      sourceY: p1.y,
      targetX: p2.x,
      targetY: p2.y,
    });
    return { path, labelX: midX, labelY: midY, polyline: myPolyline, barAnchor: anchorPt };
  }, [
    id,
    effSource,
    effTarget,
    effSourcePos,
    effTargetPos,
    effSourceSide,
    effTargetSide,
    routingType,
    data?.geometry,
    allEdges,
    nodeMap,
    obstacleRects,
    jumpRadius,
    isJumpEnabled,
    dragT,
    data?.labelT,
    data?.labelPlacement,
    data?.labelStyle?.fontSize,
    measuredLabelSize,
    isEditing,
    label,
    data?.label,
  ]);

  const controlHandles = useMemo(() => {
    if (!isEdgeSelected) return null;
    return getConnectorControlHandles({
      p1: effSource,
      p2: effTarget,
      sourceSide: effSourceSide,
      targetSide: effTargetSide,
      routingType,
      geometry: data?.geometry,
      obstacles: obstacleRects,
    });
  }, [isEdgeSelected, effSource, effTarget, effSourceSide, effTargetSide, routingType, data?.geometry, obstacleRects]);

  // Visual styling
  const strokeColor = isEdgeSelected
    ? '#06b6d4'
    : data?.color || (style?.stroke as string) || '#64748b';

  const strokeWidth = isEdgeSelected
    ? Math.max(2.5, (data?.strokeWidth || 1.5) + 1)
    : data?.strokeWidth || (style?.strokeWidth as number) || 1.5;

  const strokeDasharray =
    data?.lineStyle === 'dashed'
      ? '6 6'
      : data?.lineStyle === 'dotted'
      ? '2 4'
      : undefined;

  const edgeStyle: React.CSSProperties = {
    ...style,
    stroke: strokeColor,
    strokeWidth,
    strokeDasharray,
    filter: isEdgeSelected ? 'drop-shadow(0 0 4px rgba(6, 182, 212, 0.5))' : undefined,
    transition: 'stroke 0.2s, stroke-width 0.2s',
  };

  const edgeLabel = (typeof data?.label === 'string' ? data.label : '') || (typeof label === 'string' ? label : '');

  const commitEdgePatch = (patch: Partial<NonNullable<NeuroEdge['data']>>) => {
    if (isInStore) {
      updateEdgeData(id, patch);
    } else {
      rf.setEdges((eds) =>
        eds.map((ed) =>
          ed.id === id
            ? {
                ...ed,
                data: {
                  ...(ed.data || {}),
                  ...patch,
                },
              }
            : ed
        )
      );
    }
  };

  const handleStartEdit = () => {
    if (isInStore) {
      setEditingEdgeId(id);
    } else {
      setLocalIsEditing(true);
    }
  };

  const handleCommitEdit = (nextText: string) => {
    const trimmed = nextText.trim();
    commitEdgePatch({
      label: trimmed || undefined,
      ...(trimmed && typeof data?.labelT !== 'number' ? { labelT: 0.5 } : {}),
      ...(trimmed && !data?.labelPlacement ? { labelPlacement: 'on-line' } : {}),
    });
    if (isInStore) {
      setEditingEdgeId(null);
    } else {
      setLocalIsEditing(false);
    }
  };

  const handleCancelEdit = () => {
    if (isInStore) {
      setEditingEdgeId(null);
    } else {
      setLocalIsEditing(false);
    }
  };

  const handleLabelMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || isEditing) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    let hasDragged = false;
    let latestT: number | null = null;

    const handleMove = (ev: MouseEvent) => {
      if (!hasDragged && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) {
        return;
      }
      hasDragged = true;
      const flowPt = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      const proj = projectPointOntoPolyline(polyline, flowPt);
      latestT = proj.t;
      setDragT(proj.t);
    };

    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      if (hasDragged && latestT !== null) {
        commitEdgePatch({ labelT: latestT });
      }
      setDragT(null);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  // Resolved Arrow Markers with resilient SVG marker fallbacks
  const fallbackMarkerEndId = `neuro-marker-end-${id}`;
  const fallbackMarkerStartId = `neuro-marker-start-${id}`;
  const needsFallbackMarkerEnd = data?.arrowEnd !== false && !markerEnd;
  const needsFallbackMarkerStart = Boolean(data?.arrowStart) && !markerStart && !markerEnd;

  const resolvedMarkerEnd =
    data?.arrowEnd === false
      ? undefined
      : markerEnd || `url(#${fallbackMarkerEndId})`;

  const resolvedMarkerStart =
    data?.arrowStart
      ? markerStart || markerEnd || `url(#${fallbackMarkerStartId})`
      : undefined;

  return (
    <>
      {(needsFallbackMarkerEnd || needsFallbackMarkerStart) && (
        <defs>
          {needsFallbackMarkerEnd && (
            <marker
              id={fallbackMarkerEndId}
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <polyline
                points="0 1, 10 5, 0 9, 2 5"
                fill={strokeColor}
                stroke={strokeColor}
                strokeLinejoin="round"
              />
            </marker>
          )}
          {needsFallbackMarkerStart && (
            <marker
              id={fallbackMarkerStartId}
              viewBox="0 0 10 10"
              refX="6"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <polyline
                points="0 1, 10 5, 0 9, 2 5"
                fill={strokeColor}
                stroke={strokeColor}
                strokeLinejoin="round"
              />
            </marker>
          )}
        </defs>
      )}

      <BaseEdge
        id={id}
        path={edgePath}
        style={edgeStyle}
        markerEnd={resolvedMarkerEnd}
        markerStart={resolvedMarkerStart}
        interactionWidth={24}
      />

      {/* Bezier dashed guide lines in SVG */}
      {isEdgeSelected && controlHandles?.kind === 'bezier' && (
        <g className="react-flow__edge-geometry-guides pointer-events-none">
          <line
            x1={effSource.x}
            y1={effSource.y}
            x2={controlHandles.c1.x}
            y2={controlHandles.c1.y}
            stroke="#06b6d4"
            strokeWidth={1.2}
            strokeDasharray="3 3"
            strokeOpacity={0.7}
          />
          <line
            x1={effTarget.x}
            y1={effTarget.y}
            x2={controlHandles.c2.x}
            y2={controlHandles.c2.y}
            stroke="#06b6d4"
            strokeWidth={1.2}
            strokeDasharray="3 3"
            strokeOpacity={0.7}
          />
        </g>
      )}

      <EdgeLabelRenderer>
        {/* Interactive Perimeter Anchor Endpoint Handles (rendered in EdgeLabelRenderer so nodes never occlude them) */}
        {isEdgeSelected && (
          <div className="react-flow__edge-endpoints" data-testid={`edge-endpoints-${id}`}>
            <div
              role="button"
              tabIndex={-1}
              title="Drag along perimeter to move anchor (double-click to reset)"
              data-testid={`edge-endpoint-source-${id}`}
              className="nodrag nopan react-flow__edge-endpoint react-flow__edge-endpoint-source cursor-grab active:cursor-grabbing rounded-full"
              style={{
                position: 'absolute',
                width: 12,
                height: 12,
                transform: `translate(-50%, -50%) translate(${effSource.x}px, ${effSource.y}px)`,
                filter: 'drop-shadow(0 0 3px rgba(6, 182, 212, 0.4))',
                pointerEvents: 'all',
                zIndex: 1000,
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => {
                if (!srcRect) return;
                startFlowDrag(e, (flowPt) => {
                  const proj = projectPointToNodePerimeter(flowPt, srcRect, 0.04);
                  commitEdgeDataPatch({
                    sourceAnchor: { side: proj.side, offset: proj.offset },
                    geometry: data?.geometry
                      ? { ...data.geometry, stepPoints: undefined, stepOffset: undefined }
                      : undefined,
                  });
                });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                commitEdgeDataPatch({
                  sourceAnchor: undefined,
                  geometry: data?.geometry
                    ? { ...data.geometry, stepPoints: undefined, stepOffset: undefined }
                    : undefined,
                });
              }}
            >
              <svg width={12} height={12} viewBox="0 0 12 12" className="block pointer-events-none">
                <circle
                  cx={6}
                  cy={6}
                  r={5}
                  fill={isDark ? '#0f172a' : '#ffffff'}
                  stroke="#06b6d4"
                  strokeWidth={2}
                />
              </svg>
            </div>
            <div
              role="button"
              tabIndex={-1}
              title="Drag along perimeter to move anchor (double-click to reset)"
              data-testid={`edge-endpoint-target-${id}`}
              className="nodrag nopan react-flow__edge-endpoint react-flow__edge-endpoint-target cursor-grab active:cursor-grabbing rounded-full"
              style={{
                position: 'absolute',
                width: 12,
                height: 12,
                transform: `translate(-50%, -50%) translate(${effTarget.x}px, ${effTarget.y}px)`,
                filter: 'drop-shadow(0 0 3px rgba(6, 182, 212, 0.4))',
                pointerEvents: 'all',
                zIndex: 1000,
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => {
                if (!tgtRect) return;
                startFlowDrag(e, (flowPt) => {
                  const proj = projectPointToNodePerimeter(flowPt, tgtRect, 0.04);
                  commitEdgeDataPatch({
                    targetAnchor: { side: proj.side, offset: proj.offset },
                    geometry: data?.geometry
                      ? { ...data.geometry, stepPoints: undefined, stepOffset: undefined }
                      : undefined,
                  });
                });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                commitEdgeDataPatch({
                  targetAnchor: undefined,
                  geometry: data?.geometry
                    ? { ...data.geometry, stepPoints: undefined, stepOffset: undefined }
                    : undefined,
                });
              }}
            >
              <svg width={12} height={12} viewBox="0 0 12 12" className="block pointer-events-none">
                <circle
                  cx={6}
                  cy={6}
                  r={5}
                  fill={isDark ? '#0f172a' : '#ffffff'}
                  stroke="#06b6d4"
                  strokeWidth={2}
                />
              </svg>
            </div>
          </div>
        )}

        {/* Fine-grained geometry adjustment handles when edge is selected */}
        {isEdgeSelected && controlHandles && (
          <div
            className="react-flow__edge-geometry-handles"
            data-testid={`edge-geometry-handles-${id}`}
          >
            {controlHandles.kind === 'bezier' && (
              <>
                <div
                  role="button"
                  tabIndex={-1}
                  title="Drag control point 1 (double-click to reset)"
                  data-testid={`edge-cp1-${id}`}
                  className="nodrag nopan cursor-grab active:cursor-grabbing rounded-full"
                  style={{
                    position: 'absolute',
                    width: 11,
                    height: 11,
                    transform: `translate(-50%, -50%) translate(${controlHandles.c1.x}px, ${controlHandles.c1.y}px)`,
                    backgroundColor: '#06b6d4',
                    border: `1.5px solid ${isDark ? '#0f172a' : '#ffffff'}`,
                    pointerEvents: 'all',
                    zIndex: 1000,
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => {
                    startFlowDrag(e, (flowPt) => {
                      commitEdgeDataPatch({
                        geometry: {
                          ...data?.geometry,
                          controlPoint1: { x: Math.round(flowPt.x), y: Math.round(flowPt.y) },
                        },
                      });
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    commitEdgeDataPatch({
                      geometry: { ...data?.geometry, controlPoint1: undefined },
                    });
                  }}
                />
                <div
                  role="button"
                  tabIndex={-1}
                  title="Drag control point 2 (double-click to reset)"
                  data-testid={`edge-cp2-${id}`}
                  className="nodrag nopan cursor-grab active:cursor-grabbing rounded-full"
                  style={{
                    position: 'absolute',
                    width: 11,
                    height: 11,
                    transform: `translate(-50%, -50%) translate(${controlHandles.c2.x}px, ${controlHandles.c2.y}px)`,
                    backgroundColor: '#06b6d4',
                    border: `1.5px solid ${isDark ? '#0f172a' : '#ffffff'}`,
                    pointerEvents: 'all',
                    zIndex: 1000,
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => {
                    startFlowDrag(e, (flowPt) => {
                      commitEdgeDataPatch({
                        geometry: {
                          ...data?.geometry,
                          controlPoint2: { x: Math.round(flowPt.x), y: Math.round(flowPt.y) },
                        },
                      });
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    commitEdgeDataPatch({
                      geometry: { ...data?.geometry, controlPoint2: undefined },
                    });
                  }}
                />
              </>
            )}

            {controlHandles.kind === 'smoothstep' && (
              <>
                {(controlHandles.segments.length > 0
                  ? controlHandles.segments
                  : [{ index: 1, point: controlHandles.stepHandle, axis: controlHandles.axis }]
                ).map((seg, idx) => (
                  <div
                    key={`step-seg-${seg.index}`}
                    role="button"
                    tabIndex={-1}
                    title="Drag to adjust orthogonal segment (double-click to reset)"
                    data-testid={
                      idx === 0 ? `edge-step-handle-${id}` : `edge-step-handle-${id}-${seg.index}`
                    }
                    className={
                      seg.axis === 'y'
                        ? 'nodrag nopan cursor-ns-resize rounded'
                        : 'nodrag nopan cursor-ew-resize rounded'
                    }
                    style={{
                      position: 'absolute',
                      width: 12,
                      height: 12,
                      transform: `translate(-50%, -50%) translate(${seg.point.x}px, ${seg.point.y}px)`,
                      backgroundColor: '#06b6d4',
                      border: `1.5px solid ${isDark ? '#0f172a' : '#ffffff'}`,
                      pointerEvents: 'all',
                      zIndex: 1000,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => {
                      const basePolyline = controlHandles.polyline.map((pt) => ({ ...pt }));
                      const initialCoord = seg.axis === 'y' ? seg.point.y : seg.point.x;
                      const axis = seg.axis;
                      const segIndex = seg.index;
                      startFlowDrag(e, (flowPt, startFlowPt) => {
                        const delta = axis === 'y' ? flowPt.y - startFlowPt.y : flowPt.x - startFlowPt.x;
                        const nextStepPoints = updateSmoothstepSegment(
                          basePolyline,
                          segIndex,
                          Math.round(initialCoord + delta),
                          effSourceSide,
                          effTargetSide
                        );
                        commitEdgeDataPatch({
                          geometry: {
                            ...data?.geometry,
                            stepPoints: nextStepPoints,
                            stepOffset: undefined,
                          },
                        });
                      });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      commitEdgeDataPatch({
                        geometry: {
                          ...data?.geometry,
                          stepPoints: undefined,
                          stepOffset: undefined,
                        },
                      });
                    }}
                  />
                ))}
              </>
            )}

            {controlHandles.kind === 'straight' && (
              <>
                {controlHandles.segmentMidpoints.map((mid) => (
                  <div
                    key={`add-${mid.insertIndex}`}
                    role="button"
                    tabIndex={-1}
                    title="Drag to add waypoint"
                    data-testid={`edge-waypoint-add-${id}-${mid.insertIndex}`}
                    className="nodrag nopan cursor-crosshair rounded-full"
                    style={{
                      position: 'absolute',
                      width: 10,
                      height: 10,
                      transform: `translate(-50%, -50%) translate(${mid.point.x}px, ${mid.point.y}px)`,
                      backgroundColor: isDark ? '#0f172a' : '#ffffff',
                      border: '1.5px solid #06b6d4',
                      pointerEvents: 'all',
                      zIndex: 1000,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => {
                      const baseWaypoints = [...(data?.geometry?.waypoints ?? [])];
                      const insertIdx = mid.insertIndex;
                      startFlowDrag(e, (flowPt) => {
                        const next = [...baseWaypoints];
                        next.splice(insertIdx, 0, {
                          x: Math.round(flowPt.x),
                          y: Math.round(flowPt.y),
                        });
                        commitEdgeDataPatch({
                          geometry: { ...data?.geometry, waypoints: next },
                        });
                      });
                    }}
                  />
                ))}

                {controlHandles.waypoints.map((wp) => (
                  <div
                    key={`wp-${wp.index}`}
                    role="button"
                    tabIndex={-1}
                    title="Drag waypoint (double-click to remove)"
                    data-testid={`edge-waypoint-${id}-${wp.index}`}
                    className="nodrag nopan cursor-grab active:cursor-grabbing rounded-full"
                    style={{
                      position: 'absolute',
                      width: 12,
                      height: 12,
                      transform: `translate(-50%, -50%) translate(${wp.point.x}px, ${wp.point.y}px)`,
                      backgroundColor: '#06b6d4',
                      border: `1.5px solid ${isDark ? '#0f172a' : '#ffffff'}`,
                      pointerEvents: 'all',
                      zIndex: 1000,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => {
                      const idx = wp.index;
                      const baseWaypoints = [...(data?.geometry?.waypoints ?? [])];
                      startFlowDrag(e, (flowPt) => {
                        const next = [...baseWaypoints];
                        next[idx] = { x: Math.round(flowPt.x), y: Math.round(flowPt.y) };
                        commitEdgeDataPatch({
                          geometry: { ...data?.geometry, waypoints: next },
                        });
                      });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      const next = (data?.geometry?.waypoints ?? []).filter(
                        (_, i) => i !== wp.index
                      );
                      commitEdgeDataPatch({
                        geometry: {
                          ...data?.geometry,
                          waypoints: next.length > 0 ? next : undefined,
                        },
                      });
                    }}
                  />
                ))}
              </>
            )}
          </div>
        )}
        {/* Floating Quick Setting Menu when edge is selected */}
        {shouldShowActionBar && (
          <DraggableEdgeFloatingBar
            anchor={barAnchor}
            edgeId={id}
            edgeIds={isMultiEdge ? effectiveSelectedEdgeIds : undefined}
          />
        )}

        {(edgeLabel || isEditing) && (
          <ConnectorLabelOverlay
            edgeId={id}
            label={edgeLabel}
            x={labelX}
            y={labelY}
            placement={data?.labelPlacement || 'on-line'}
            labelStyle={data?.labelStyle}
            isDark={isDark}
            isEditing={isEditing}
            isDragging={dragT !== null}
            onStartEdit={handleStartEdit}
            onCommitEdit={handleCommitEdit}
            onCancelEdit={handleCancelEdit}
            onMouseDownDrag={handleLabelMouseDown}
            onMeasureSize={handleMeasureLabelSize}
            onSelectEdge={(e) => {
              const store = useProjectStore.getState();
              if (!store.edges[id]) {
                const isMulti = e.metaKey || e.ctrlKey || e.shiftKey;
                rf.setEdges((eds) =>
                  eds.map((edge) => ({
                    ...edge,
                    selected: isMulti
                      ? edge.id === id
                        ? !edge.selected
                        : edge.selected
                      : edge.id === id,
                  }))
                );
                if (!isMulti) {
                  rf.setNodes((nds) => nds.map((n) => ({ ...n, selected: false })));
                }
                return;
              }
              if (store.toolMode === 'select') {
                const isMulti = e.metaKey || e.ctrlKey || e.shiftKey;
                if (isMulti) {
                  const next = store.selectedEdgeIds.includes(id)
                    ? store.selectedEdgeIds.filter((eid) => eid !== id)
                    : [...store.selectedEdgeIds, id];
                  store.setSelectedEdges(next);
                } else {
                  store.setSelectedEdges([id]);
                  store.setSelectedNodes([]);
                }
              }
            }}
          />
        )}
      </EdgeLabelRenderer>
    </>
  );
}

export default React.memo(JumpConnectorEdge);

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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  type EdgeProps,
  useEdges,
  useNodes,
  useReactFlow,
  getSmoothStepPath,
  getBezierPath,
  getStraightPath,
} from '@xyflow/react';
import type {
  ConnectorLabelPlacement,
  NeuroEdge,
  NodeStyle,
  Point,
} from '../../../types/index.ts';
import {
  GraphRoutingEngine,
  computeSmartLabelPosition,
  computeLabelPositionWithPlacement,
  projectPointOntoPolyline,
  sampleEdgePolyline,
  computeJumpArcsForPolyline,
  buildPolylineJumpSvgPath,
  type JumpArcData,
  type LeafRect,
  type HandleSide,
} from '../../../engine/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { clampFontSize, verticalAlignToFlex } from '../nodes/nodeStyleUtils.ts';
import { EdgeFloatingActionBar } from './EdgeFloatingActionBar.tsx';

export type { JumpArcData };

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
}) => {
  const [draft, setDraft] = useState(label);
  const inputRef = useRef<HTMLInputElement | null>(null);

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
        isMasked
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

  // Helper to resolve handle coordinates of another edge
  const getHandlePoint = (
    nodeId: string,
    handleId?: string | null,
    defaultSide: 'top' | 'right' | 'bottom' | 'left' = 'bottom'
  ): Point | null => {
    const n = nodeMap.get(nodeId);
    if (!n) return null;
    const rawSide = handleId || defaultSide;
    const side = (rawSide ? rawSide.replace('-plus', '') : defaultSide) as 'top' | 'right' | 'bottom' | 'left';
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

  // Compute edge path according to routingType
  const { path: edgePath, labelX, labelY, polyline } = useMemo(() => {
    const p1: Point = { x: sourceX, y: sourceY };
    const p2: Point = { x: targetX, y: targetY };

    // Smart label placement that avoids leaf nodes and other edge labels across all routing types
    let midX = (sourceX + targetX) / 2;
    let midY = (sourceY + targetY) / 2;
    const hasLabel = Boolean(label || data?.label);

    const posToSide = (pos?: Position): HandleSide => {
      switch (pos) {
        case Position.Top:
          return 'top';
        case Position.Right:
          return 'right';
        case Position.Left:
          return 'left';
        default:
          return 'bottom';
      }
    };

    const handleToSide = (handleId?: string | null, fallback: HandleSide = 'bottom'): HandleSide => {
      if (!handleId) return fallback;
      const clean = handleId.replace('-plus', '');
      if (clean === 'top' || clean === 'right' || clean === 'bottom' || clean === 'left') {
        return clean;
      }
      return fallback;
    };

    const myPolyline = sampleEdgePolyline({
      p1,
      p2,
      sourceSide: posToSide(sourcePosition),
      targetSide: posToSide(targetPosition),
      routingType,
    });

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
      const placed = computeLabelPositionWithPlacement(
        myPolyline,
        effectiveT,
        labelPlacement,
        16 + labelFontSize * 0.4
      );
      midX = placed.x;
      midY = placed.y;
    } else if (hasLabel) {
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

    if (isJumpEnabled) {

      const otherPolylines: Array<{ id: string; points: Point[] }> = [];
      for (const other of allEdges) {
        if (other.id === id) continue;
        const q1 = getHandlePoint(other.source, other.sourceHandle, 'bottom');
        const q2 = getHandlePoint(other.target, other.targetHandle, 'top');
        if (!q1 || !q2) continue;
        const otherData = other.data as NeuroEdge['data'] | undefined;
        const otherRaw = otherData?.routingType || (other.type !== 'jump' && other.type !== 'default' ? other.type : undefined) || 'smoothstep';
        const otherRouting = otherRaw === 'jump' ? 'straight' : otherRaw;
        otherPolylines.push({
          id: other.id,
          points: sampleEdgePolyline({
            p1: q1,
            p2: q2,
            sourceSide: handleToSide(other.sourceHandle, 'bottom'),
            targetSide: handleToSide(other.targetHandle, 'top'),
            routingType: otherRouting,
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
        };
      }
    }

    // 1. Smoothstep (Orthogonal Step Line)
    if (routingType === 'smoothstep') {
      const [path] = getSmoothStepPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
        borderRadius: 4,
      });
      return { path, labelX: midX, labelY: midY, polyline: myPolyline };
    }

    // 2. Bezier (Curved Smooth Line)
    if (routingType === 'bezier') {
      const [path] = getBezierPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
      });
      return { path, labelX: midX, labelY: midY, polyline: myPolyline };
    }

    // 3. Straight Line
    const [path] = getStraightPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
    });
    return { path, labelX: midX, labelY: midY, polyline: myPolyline };
  }, [
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    routingType,
    allEdges,
    nodeMap,
    jumpRadius,
    isJumpEnabled,
    dragT,
    data?.labelT,
    data?.labelPlacement,
    data?.labelStyle?.fontSize,
    isEditing,
    label,
    data?.label,
  ]);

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

      {/* Endpoints hollow circles when edge is selected indicating reconnectable handles */}
      {isEdgeSelected && (
        <g className="react-flow__edge-endpoints" data-testid={`edge-endpoints-${id}`}>
          {/* Source endpoint hollow circle */}
          <circle
            cx={sourceX}
            cy={sourceY}
            r={5}
            fill={isDark ? '#0f172a' : '#ffffff'}
            stroke="#06b6d4"
            strokeWidth={2}
            className="react-flow__edge-endpoint react-flow__edge-endpoint-source pointer-events-none"
            data-testid={`edge-endpoint-source-${id}`}
            style={{
              filter: 'drop-shadow(0 0 3px rgba(6, 182, 212, 0.4))',
            }}
          />
          {/* Target endpoint hollow circle */}
          <circle
            cx={targetX}
            cy={targetY}
            r={5}
            fill={isDark ? '#0f172a' : '#ffffff'}
            stroke="#06b6d4"
            strokeWidth={2}
            className="react-flow__edge-endpoint react-flow__edge-endpoint-target pointer-events-none"
            data-testid={`edge-endpoint-target-${id}`}
            style={{
              filter: 'drop-shadow(0 0 3px rgba(6, 182, 212, 0.4))',
            }}
          />
        </g>
      )}

      <EdgeLabelRenderer>
        {/* Floating Quick Setting Menu when edge is selected */}
        {shouldShowActionBar && (
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -100%) translate(${labelX}px, ${labelY - 10}px)`,
              pointerEvents: 'all',
              zIndex: 999999,
            }}
          >
            <EdgeFloatingActionBar
              edgeId={id}
              edgeIds={isMultiEdge ? effectiveSelectedEdgeIds : undefined}
            />
          </div>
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

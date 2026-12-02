/**
 * Creative-Neuro Canvas Subsystem - Custom Shape Node
 * Path: src/components/canvas/nodes/ShapeNode.tsx
 *
 * Implements:
 * - 10+ pure SVG shape geometries (rectangle, rounded, stadium/pill, diamond,
 *   circle, cylinder/database, subroutine, asymmetry/note, inverted_trapezoid,
 *   parallelogram, hexagon)
 * - 4-direction hover quick-add (+) buttons powered by findCollisionFreePosition
 * - 4-way connection handles (top, right, bottom, left)
 * - Double-click inline label editing
 */

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { useStoreApi, type NodeProps } from '@xyflow/react';

import type { NeuroNode, ShapeType } from '../../../types/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import {
  findCollisionFreePosition,
  getLineArrowPoints,
  computeLineEndpointDrag,
  snapLineRotationAngle,
  type PlacementDirection,
} from '../../../engine/index.ts';
import { NodeFloatingActionBar } from '../NodeFloatingActionBar.tsx';
import { ResizeHandles, useNodeResize, useSubCanvasContext } from './ResizeHandles.tsx';
import { ConnectorHandles } from './ConnectorHandles.tsx';
import { resolveNodeStyle, verticalAlignToFlex } from './nodeStyleUtils.ts';
import {
  spawnChildNode,
  spawnSiblingNode,
  spawnDirectionalNode,
  navigateSelectionDirectionally,
  nudgeSelectedNodes,
} from '../../workspace/ShortcutsHandler.tsx';

export type NormalizedShape =
  | 'rectangle'
  | 'rounded'
  | 'stadium'
  | 'diamond'
  | 'circle'
  | 'cylinder'
  | 'subroutine'
  | 'asymmetry'
  | 'inverted_trapezoid'
  | 'parallelogram'
  | 'hexagon'
  | 'line';

export function normalizeShapeType(raw?: ShapeType | string): NormalizedShape {
  const s = raw?.toLowerCase().replace(/[-_ ]/g, '') || 'rectangle';
  if (s === 'rect' || s === 'rectangle') return 'rectangle';
  if (s === 'round' || s === 'rounded') return 'rounded';
  if (s === 'stadium' || s === 'pill') return 'stadium';
  if (s === 'diamond') return 'diamond';
  if (s === 'circle') return 'circle';
  if (s === 'cylinder' || s === 'database') return 'cylinder';
  if (s === 'subroutine') return 'subroutine';
  if (s === 'asymmetry' || s === 'asymmetric' || s === 'note' || s === 'flag') return 'asymmetry';
  if (s.includes('trapezoid')) return 'inverted_trapezoid';
  if (s === 'parallelogram') return 'parallelogram';
  if (s === 'hexagon') return 'hexagon';
  if (s === 'line') return 'line';
  return 'rectangle';
}

/**
 * Computes the exact intersection coordinates of the node's horizontal centerline (y = H / 2)
 * and vertical centerline (x = W / 2) with the rendered SVG boundary of the shape.
 */
export function getShapeHandleIntersections(
  W: number,
  H: number,
  rawShapeType?: ShapeType | string
): {
  top: { x: number; y: number };
  right: { x: number; y: number };
  bottom: { x: number; y: number };
  left: { x: number; y: number };
} {
  const shapeType = normalizeShapeType(rawShapeType);
  let leftX = 1;
  let rightX = W - 1;
  const topY = 1;
  const bottomY = H - 1;

  if (shapeType === 'asymmetry') {
    leftX = 14;
    rightX = W - 1;
  } else if (shapeType === 'inverted_trapezoid') {
    leftX = 8.5;
    rightX = W - 8.5;
  } else if (shapeType === 'parallelogram') {
    leftX = 9.5;
    rightX = W - 9.5;
  } else if (shapeType === 'line') {
    return {
      top: { x: W / 2, y: H / 2 },
      right: { x: W - 1, y: H / 2 },
      bottom: { x: W / 2, y: H / 2 },
      left: { x: 1, y: H / 2 },
    };
  }

  return {
    top: { x: W / 2, y: topY },
    right: { x: rightX, y: H / 2 },
    bottom: { x: W / 2, y: bottomY },
    left: { x: leftX, y: H / 2 },
  };
}

/**
 * Spawns a new shape node in one of the 4 peripheral directions (top, right, bottom, left)
 * relative to the source node, creates a connecting edge between them, and immediately selects
 * the newly spawned node (clearing selection on the previous node).
 */
export function quickAddDirectionalNode(
  sourceNodeId: string,
  direction: PlacementDirection
): { nodeId: string; edgeId?: string } | null {
  const store = useProjectStore.getState();
  const activePage = store.pages[store.activePageId];
  const existingNodes = activePage
    ? activePage.nodeIds
        .map((nid) => store.nodes[nid])
        .filter((n): n is NeuroNode => Boolean(n))
    : Object.values(store.nodes);

  const targetNode = store.nodes[sourceNodeId];
  if (!targetNode) return null;

  const W =
    targetNode.type === 'frame' || targetNode.type === 'image' || targetNode.type === 'text'
      ? 160
      : targetNode.width || 160;
  const H =
    targetNode.type === 'frame' || targetNode.type === 'image' || targetNode.type === 'text'
      ? 60
      : targetNode.height || 60;

  const isDark = store.themeMode === 'dark';
  const resolvedBg =
    targetNode.data?.backgroundColor && targetNode.data.backgroundColor !== 'transparent'
      ? targetNode.data.backgroundColor
      : isDark
      ? '#1e293b'
      : '#ffffff';
  const resolvedBorder =
    targetNode.data?.borderColor && targetNode.data.borderColor !== 'transparent'
      ? targetNode.data.borderColor
      : isDark
      ? '#475569'
      : '#cbd5e1';
  const resolvedColor =
    targetNode.data?.color || (isDark ? '#f8fafc' : '#0f172a');

  const candidatePos = findCollisionFreePosition(targetNode, direction, existingNodes, {
    defaultWidth: W,
    defaultHeight: H,
    margin: 30,
  });

  const opposites: Record<PlacementDirection, { sourceHandle: string; targetHandle: string }> = {
    top: { sourceHandle: 'top', targetHandle: 'bottom' },
    right: { sourceHandle: 'right', targetHandle: 'left' },
    bottom: { sourceHandle: 'bottom', targetHandle: 'top' },
    left: { sourceHandle: 'left', targetHandle: 'right' },
  };

  const { sourceHandle, targetHandle } = opposites[direction];
  const defaultRouting = store.defaultEdgeRoutingType || 'smoothstep';

  // Atomically create the connected node and edge
  const result = store.addConnectedNode(
    {
      type: 'shape',
      position: candidatePos,
      width: W,
      height: H,
      parentId: targetNode.parentId,
      extent: targetNode.extent,
      locked: false,
      data: {
        label: 'New Node',
        locked: false,
        shapeType: targetNode.data?.shapeType || 'rounded',
        backgroundColor: resolvedBg,
        borderColor: resolvedBorder,
        color: resolvedColor,
      },
    },
    {
      source: targetNode.id,
      target: '',
      sourceHandle,
      targetHandle,
      type: defaultRouting,
      data: {
        routingType: defaultRouting,
      },
    }
  );

  // Update directional spawn memory context for subsequent shortcuts
  store.setLastDirection(direction);

  // Immediately select the newly created node, clearing selection on previous node
  store.setSelectedNodes([result.nodeId]);

  return result;
}

interface LineTemporalSession {
  startW: number;
  startH: number;
  startRot: number;
  startPosX: number;
  startPosY: number;
  commit: () => void;
}

function startLineTemporalSession(
  id: string,
  fallbackWidth = 160,
  fallbackHeight = 32
): LineTemporalSession | null {
  const state = useProjectStore.getState();
  const startNode = state.nodes[id];
  if (!startNode || startNode.locked || startNode.data?.locked) return null;

  const startW = startNode.width || fallbackWidth;
  const startH = startNode.height || fallbackHeight;
  const startRot = startNode.data?.rotation ?? 0;
  const startPosX = startNode.position.x;
  const startPosY = startNode.position.y;

  const startSnapshot = {
    project: state.project,
    boards: state.boards,
    pages: state.pages,
    nodes: JSON.parse(JSON.stringify(state.nodes)),
    edges: state.edges,
    activePageId: state.activePageId,
  };

  useProjectStore.temporal.getState().pause();
  useProjectStore.setState({ isResizing: true });

  const commit = () => {
    useProjectStore.setState((s) => {
      s.isResizing = false;
      const page = s.pages[s.activePageId];
      if (page) page.updatedAt = Date.now();
      s.project.updatedAt = Date.now();
    });

    const endNode = useProjectStore.getState().nodes[id];
    const hasChanged = Boolean(
      endNode &&
        (endNode.width !== startW ||
          endNode.position.x !== startPosX ||
          endNode.position.y !== startPosY ||
          (endNode.data?.rotation ?? 0) !== startRot)
    );

    if (hasChanged) {
      useProjectStore.temporal.setState((t) => {
        const pastStates = [...t.pastStates, startSnapshot];
        if (pastStates.length > 100) pastStates.shift();
        return {
          pastStates,
          futureStates: [],
        };
      });
    }

    useProjectStore.temporal.getState().resume();
  };

  return { startW, startH, startRot, startPosX, startPosY, commit };
}

export function createLineEndpointDragHandlers(params: {
  id: string;
  endpoint: 'start' | 'end';
  startClientX: number;
  startClientY: number;
  getZoom: () => number;
  fallbackWidth?: number;
  fallbackHeight?: number;
}): {
  onMouseMove: (moveEvent: { clientX: number; clientY: number; shiftKey: boolean }) => void;
  onMouseUp: () => void;
} | null {
  const { id, endpoint, startClientX, startClientY, getZoom, fallbackWidth, fallbackHeight } = params;
  const session = startLineTemporalSession(id, fallbackWidth, fallbackHeight);
  if (!session) return null;

  const { startW, startH, startRot, startPosX, startPosY, commit } = session;
  const startCenter = {
    x: startPosX + startW / 2,
    y: startPosY + startH / 2,
  };

  return {
    onMouseMove: (moveEvent) => {
      const zoom = getZoom() || 1;
      const dx = (moveEvent.clientX - startClientX) / zoom;
      const dy = (moveEvent.clientY - startClientY) / zoom;

      const next = computeLineEndpointDrag({
        center: startCenter,
        length: startW,
        rotationDeg: startRot,
        endpoint,
        delta: { x: dx, y: dy },
        shiftKey: moveEvent.shiftKey,
        minLength: 24,
      });

      const nextPos = {
        x: Math.round(next.center.x - next.length / 2),
        y: Math.round(next.center.y - startH / 2),
      };
      const nextWidth = Math.round(next.length);
      useProjectStore.setState((s) => {
        const n = s.nodes[id];
        if (!n) return;
        n.position = nextPos;
        n.width = nextWidth;
        n.height = startH;
        n.measured = { width: nextWidth, height: startH };
        if (!moveEvent.shiftKey) {
          n.data.rotation = Math.round(next.rotationDeg);
        }
      });
    },
    onMouseUp: commit,
  };
}

export function createLineRotateDragHandlers(params: {
  id: string;
  centerClientX: number;
  centerClientY: number;
  fallbackWidth?: number;
  fallbackHeight?: number;
}): {
  onMouseMove: (moveEvent: { clientX: number; clientY: number; shiftKey: boolean }) => void;
  onMouseUp: () => void;
} | null {
  const { id, centerClientX, centerClientY, fallbackWidth, fallbackHeight } = params;
  const session = startLineTemporalSession(id, fallbackWidth, fallbackHeight);
  if (!session) return null;

  const { commit } = session;

  return {
    onMouseMove: (moveEvent) => {
      const dx = moveEvent.clientX - centerClientX;
      const dy = moveEvent.clientY - centerClientY;
      // Handle is placed at -90 deg (top of line), so add 90 deg to align 0 deg with horizontal
      const rawAngle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      const snapped = snapLineRotationAngle(rawAngle, moveEvent.shiftKey);
      useProjectStore.setState((s) => {
        const n = s.nodes[id];
        if (n) {
          n.data.rotation = snapped;
        }
      });
    },
    onMouseUp: commit,
  };
}

export function ShapeNode({
  id,
  data: rawData,
  selected,
  width = 160,
  height = 60,
}: NodeProps) {
  const data = rawData as unknown as NeuroNode['data'];
  const subCanvas = useSubCanvasContext();
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const editingInitialValue = useProjectStore((s) => s.editingInitialValue);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);

  const [isEditingLocal, setIsEditingLocal] = useState(false);
  const isEditing = isEditingLocal || (!subCanvas && isEditingStore);
  const [label, setLabel] = useState(data?.label || 'New Node');
  const inputRef = useRef<HTMLInputElement>(null);

  const storeApi = useStoreApi();
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const connectorSourceNodeId = useProjectStore((s) => s.connectorSourceNodeId);
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const isStoreSelected = useProjectStore((s) => s.selectedNodeIds.includes(id));
  const isConnectorSource = !subCanvas && connectorSourceNodeId === id;
  const isNodeSelected = Boolean(selected || (!subCanvas && isStoreSelected));
  const isSingleSelected = !subCanvas && isNodeSelected && selectedNodeCount === 1;
  const shouldRenderInput = isSingleSelected || isEditing;

  const storeWidth = useProjectStore((s) => s.nodes[id]?.width);
  const storeHeight = useProjectStore((s) => s.nodes[id]?.height);
  const handleResizeMouseDown = useNodeResize({
    id,
    defaultWidth: storeWidth || width || 160,
    defaultHeight: storeHeight || height || 60,
    minWidth: 64,
    minHeight: 36,
  });

  useEffect(() => {
    if (!isEditing) {
      setLabel(data?.label || '');
    }
  }, [data?.label, isEditing]);

  useEffect(() => {
    if (isEditingStore) {
      setIsEditingLocal(true);
      const currentText = data?.label || '';
      const raw = currentText.trim().toLowerCase();
      const isPlaceholder =
        !raw ||
        raw === 'new node' ||
        raw === 'empty node' ||
        raw === 'child node' ||
        raw === 'sibling node';

      if (editingInitialValue !== null && editingInitialValue !== undefined) {
        if (editingInitialValue === ' ') {
          // Space: Append from the last character!
          setLabel(isPlaceholder ? ' ' : currentText + ' ');
        } else if (editingInitialValue === '') {
          // IME composition start or clear: replace with empty string
          setLabel('');
        } else {
          // Direct type-to-edit: REPLACE content with typed character!
          setLabel(editingInitialValue);
        }
      } else if (!isEditingLocal) {
        // Explicit edit mode (F2 / Shift+Enter / double click): keep existing text
        setLabel(currentText);
      }
    }
  }, [isEditingStore, editingInitialValue, data?.label, isEditingLocal]);

  useEffect(() => {
    if (shouldRenderInput && inputRef.current) {
      if (isEditing) {
        if (document.activeElement !== inputRef.current) {
          inputRef.current.focus({ preventScroll: true });
        }
        if (editingInitialValue !== null && editingInitialValue !== undefined) {
          const len = inputRef.current.value.length;
          inputRef.current.setSelectionRange(len, len);
        } else if (!isEditingLocal) {
          inputRef.current.select();
        }
      } else if (isSingleSelected) {
        if (document.activeElement !== inputRef.current) {
          inputRef.current.focus({ preventScroll: true });
          inputRef.current.select();
        }
      }
    }
  }, [shouldRenderInput, isEditing, isSingleSelected, editingInitialValue, isEditingLocal]);

  const shapeType = normalizeShapeType(data?.shapeType);
  const W = width || 160;
  const H = height || 60;

  // Exact intersection coordinates of horizontal/vertical centerlines with the SVG shape boundary
  const handlePositions = useMemo(
    () => getShapeHandleIntersections(W, H, shapeType),
    [W, H, shapeType]
  );

  // Pure SVG Geometry Generator
  const shapeSvg = useMemo(() => {
    const strokeWidth = data?.borderWidth ?? 1.5;
    const fill = data?.backgroundColor || '#1e293b';
    const stroke = data?.borderColor || '#475569';
    const strokeDasharray =
      data?.borderStyle === 'dashed'
        ? '6 4'
        : data?.borderStyle === 'dotted'
        ? '2 3'
        : data?.style?.strokeDasharray;

    const commonProps = {
      fill,
      stroke,
      strokeWidth,
      strokeDasharray,
    };

    switch (shapeType) {
      case 'rounded':
        return (
          <rect
            x={1}
            y={1}
            width={W - 2}
            height={H - 2}
            rx={16}
            ry={16}
            {...commonProps}
          />
        );
      case 'stadium':
        return (
          <rect
            x={1}
            y={1}
            width={W - 2}
            height={H - 2}
            rx={(H - 2) / 2}
            ry={(H - 2) / 2}
            {...commonProps}
          />
        );
      case 'diamond':
        return (
          <polygon
            points={`${W / 2},1 ${W - 1},${H / 2} ${W / 2},${H - 1} 1,${H / 2}`}
            {...commonProps}
          />
        );
      case 'circle':
        return (
          <ellipse
            cx={W / 2}
            cy={H / 2}
            rx={(W - 2) / 2}
            ry={(H - 2) / 2}
            {...commonProps}
          />
        );
      case 'cylinder': {
        const ry = Math.min(10, H / 5);
        return (
          <g {...commonProps}>
            <path
              d={`M 1,${ry} L 1,${H - ry} A ${(W - 2) / 2} ${ry} 0 0 0 ${W - 1},${H - ry} L ${W - 1},${ry}`}
            />
            <ellipse cx={W / 2} cy={ry} rx={(W - 2) / 2} ry={ry} />
            <path
              d={`M 1,${ry} A ${(W - 2) / 2} ${ry} 0 0 0 ${W - 1},${ry}`}
              fill="none"
            />
          </g>
        );
      }
      case 'subroutine':
        return (
          <g {...commonProps}>
            <rect x={1} y={1} width={W - 2} height={H - 2} rx={2} />
            <line x1={12} y1={1} x2={12} y2={H - 1} />
            <line x1={W - 12} y1={1} x2={W - 12} y2={H - 1} />
          </g>
        );
      case 'asymmetry': {
        const notch = 14;
        return (
          <polygon
            points={`1,1 ${W - notch},1 ${W - 1},${H / 2} ${W - notch},${H - 1} 1,${H - 1} ${notch},${H / 2}`}
            {...commonProps}
          />
        );
      }
      case 'inverted_trapezoid': {
        const inset = 16;
        return (
          <polygon
            points={`1,1 ${W - 1},1 ${W - inset},${H - 1} ${inset},${H - 1}`}
            {...commonProps}
          />
        );
      }
      case 'parallelogram': {
        const skew = 18;
        return (
          <polygon
            points={`${skew},1 ${W - 1},1 ${W - skew},${H - 1} 1,${H - 1}`}
            {...commonProps}
          />
        );
      }
      case 'hexagon': {
        const off = 16;
        return (
          <polygon
            points={`${off},1 ${W - off},1 ${W - 1},${H / 2} ${W - off},${H - 1} ${off},${H - 1} 1,${H / 2}`}
            {...commonProps}
          />
        );
      }
      case 'line': {
        const lineStroke = data?.borderColor || '#94a3b8';
        const lineStrokeWidth = data?.borderWidth ?? 2;
        const arrowSize = data?.arrowSize ?? data?.style?.arrowSize ?? 10;
        const arrowStart = Boolean(data?.arrowStart ?? data?.style?.arrowStart);
        const arrowEnd = Boolean(data?.arrowEnd ?? data?.style?.arrowEnd);
        const cy = H / 2;
        const x1 = arrowStart ? arrowSize : 1;
        const x2 = W - (arrowEnd ? arrowSize : 1);
        return (
          <g>
            <line
              x1={x1}
              y1={cy}
              x2={x2}
              y2={cy}
              stroke={lineStroke}
              strokeWidth={lineStrokeWidth}
              strokeDasharray={strokeDasharray}
              strokeLinecap="round"
            />
            {arrowStart && (
              <polygon
                points={getLineArrowPoints({
                  tipX: 1,
                  tipY: cy,
                  direction: 'start',
                  arrowSize,
                })}
                fill={lineStroke}
              />
            )}
            {arrowEnd && (
              <polygon
                points={getLineArrowPoints({
                  tipX: W - 1,
                  tipY: cy,
                  direction: 'end',
                  arrowSize,
                })}
                fill={lineStroke}
              />
            )}
          </g>
        );
      }
      case 'rectangle':
      default:
        return (
          <rect
            x={1}
            y={1}
            width={W - 2}
            height={H - 2}
            rx={4}
            ry={4}
            {...commonProps}
          />
        );
    }
  }, [W, H, shapeType, data]);

  // 4-Direction Quick-Add handler
  const handleQuickAdd = useCallback(
    (direction: PlacementDirection) => {
      quickAddDirectionalNode(id, direction);
    },
    [id]
  );

  const handleCommit = useCallback(() => {
    setIsEditingLocal(false);
    if (!subCanvas && isEditingStore) {
      setEditingNodeId(null);
    }
    if (label !== data?.label) {
      if (subCanvas) {
        subCanvas.updateNodeLabel(id, label);
      } else {
        updateNodeData(id, { label });
      }
    }
  }, [id, label, data?.label, isEditingStore, setEditingNodeId, updateNodeData, subCanvas]);

  const resolvedStyle = resolveNodeStyle(data, {
    fontSize: 13,
    textAlign: 'center',
    verticalAlign: 'middle',
  });
  const isLineShape = shapeType === 'line';
  const lineRotation = data?.rotation ?? data?.style?.rotation ?? 0;

  const handleLineEndpointMouseDown = useCallback(
    (e: React.MouseEvent, endpoint: 'start' | 'end') => {
      if (e.button !== 0 || subCanvas) return;
      e.stopPropagation();
      e.preventDefault();
      const handlers = createLineEndpointDragHandlers({
        id,
        endpoint,
        startClientX: e.clientX,
        startClientY: e.clientY,
        getZoom: () => {
          const rfTransform = storeApi.getState().transform;
          return rfTransform && rfTransform[2] ? rfTransform[2] : 1;
        },
        fallbackWidth: W,
        fallbackHeight: H,
      });
      if (!handlers) return;

      const onMouseMove = (moveEvent: MouseEvent) => handlers.onMouseMove(moveEvent);
      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        handlers.onMouseUp();
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [id, W, H, storeApi, subCanvas]
  );

  const handleLineRotateMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0 || subCanvas) return;
      e.stopPropagation();
      e.preventDefault();
      const nodeEl = (e.currentTarget as HTMLElement).closest('.react-flow__node');
      const rect = nodeEl?.getBoundingClientRect();
      const centerClientX = rect ? rect.left + rect.width / 2 : e.clientX;
      const centerClientY = rect ? rect.top + rect.height / 2 : e.clientY;
      const handlers = createLineRotateDragHandlers({
        id,
        centerClientX,
        centerClientY,
        fallbackWidth: W,
        fallbackHeight: H,
      });
      if (!handlers) return;

      const onMouseMove = (moveEvent: MouseEvent) => handlers.onMouseMove(moveEvent);
      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        handlers.onMouseUp();
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [id, W, H, subCanvas]
  );

  return (
    <div
      style={{
        width: W,
        height: H,
        opacity: resolvedStyle.opacity,
        alignItems: verticalAlignToFlex(resolvedStyle.verticalAlign),
      }}
      className={`relative group flex justify-center cursor-pointer transition-shadow ${
        isConnectorSource
          ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-slate-900 shadow-[0_0_15px_rgba(52,211,153,0.7)] animate-pulse rounded-lg'
          : isNodeSelected && !isLineShape
          ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-900 shadow-[0_0_15px_rgba(6,182,212,0.6)] rounded-lg'
          : ''
      }`}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (subCanvas) {
          setIsEditingLocal(true);
          return;
        }
        const store = useProjectStore.getState();
        const storeNode = store.nodes[id];
        const gid = storeNode?.groupId || storeNode?.data?.groupId;
        if (gid && store.editingGroupId !== gid) {
          store.setEditingGroupId(gid);
          store.setSelectedNodes([id]);
          return;
        }
        setIsEditingLocal(true);
        setEditingNodeId(id, null);
      }}
    >
      {/* Horizontal Floating Quick-Action Menu directly above node when single node is selected */}
      {!subCanvas && isNodeSelected && selectedNodeCount <= 1 && <NodeFloatingActionBar nodeId={id} />}

      {/* 8-Direction Corner & Edge Resize Handles (hidden for line shapes which use endpoint + rotation handles) */}
      {!isLineShape && (
        <ResizeHandles
          isSelected={isNodeSelected}
          testIdPrefix="shape"
          onResizeMouseDown={handleResizeMouseDown}
        />
      )}

      {/* Line-specific endpoint & rotation handles when selected */}
      {isLineShape && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            transform: `rotate(${lineRotation}deg)`,
            transformOrigin: 'center center',
          }}
        >
          <svg
            width={W}
            height={H}
            className="absolute inset-0 pointer-events-none drop-shadow-sm overflow-visible"
          >
            {shapeSvg}
          </svg>
          {isNodeSelected && !subCanvas && (
            <>
              <div
                data-testid="line-handle-start"
                title="Drag to extend/rotate (Shift locks direction)"
                onMouseDown={(e) => handleLineEndpointMouseDown(e, 'start')}
                className="nodrag nopan pointer-events-auto absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-cyan-400 border-2 border-slate-950 shadow cursor-ew-resize z-30 hover:scale-125 transition-transform"
              />
              <div
                data-testid="line-handle-end"
                title="Drag to extend/rotate (Shift locks direction)"
                onMouseDown={(e) => handleLineEndpointMouseDown(e, 'end')}
                className="nodrag nopan pointer-events-auto absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-cyan-400 border-2 border-slate-950 shadow cursor-ew-resize z-30 hover:scale-125 transition-transform"
              />
              <div
                className="pointer-events-none absolute left-1/2 -top-5 -translate-x-1/2 w-px h-5 bg-cyan-400/70"
              />
              <div
                data-testid="line-handle-rotate"
                title="Drag to rotate (Shift locks 0°, 30°, 45°, 60°, 90°)"
                onMouseDown={handleLineRotateMouseDown}
                className="nodrag nopan pointer-events-auto absolute left-1/2 -top-7 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-slate-950 shadow cursor-grab active:cursor-grabbing z-30 hover:scale-125 transition-transform"
              />
            </>
          )}
        </div>
      )}

      {/* Connector Source Selection Badge */}
      {isConnectorSource && (
        <div className="absolute -bottom-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500 text-slate-950 shadow-md whitespace-nowrap z-40 pointer-events-none">
          Connecting source (click target node)
        </div>
      )}

      {/* SVG Shape Geometry (non-line shapes) */}
      {!isLineShape && (
        <svg
          width={W}
          height={H}
          className="absolute inset-0 pointer-events-none drop-shadow-sm"
        >
          {shapeSvg}
        </svg>
      )}

      {/* Label / Inline Input */}
      <div className="relative z-10 px-3 py-1.5 text-center pointer-events-auto max-w-[90%] w-full flex items-center justify-center">
        {shouldRenderInput ? (
          <input
            ref={inputRef}
            type="text"
            value={label}
            onChange={(e) => {
              setIsEditingLocal(true);
              if (!subCanvas && !isEditingStore) {
                setEditingNodeId(id, e.target.value);
              }
              setLabel(e.target.value);
            }}
            onCompositionStart={() => {
              setIsEditingLocal(true);
              if (!subCanvas && !isEditingStore) {
                setEditingNodeId(id, '');
              }
            }}
            onCompositionEnd={(e) => {
              setLabel(e.currentTarget.value);
            }}
            onBlur={handleCommit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.nativeEvent.isComposing) return;

              if (subCanvas) {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommit();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.nativeEvent.stopImmediatePropagation?.();
                  setLabel(data?.label || '');
                  setIsEditingLocal(false);
                }
                return;
              }

              // Space key when single selected: append space to the end
              if (e.key === ' ' && !isEditing) {
                e.preventDefault();
                setIsEditingLocal(true);
                setEditingNodeId(id, ' ');
                const newLabel = (label || '') + ' ';
                setLabel(newLabel);
                requestAnimationFrame(() => {
                  if (inputRef.current) {
                    inputRef.current.focus({ preventScroll: true });
                    inputRef.current.setSelectionRange(newLabel.length, newLabel.length);
                  }
                });
                return;
              }

              // Printable single character when not editing: DIRECTLY REPLACE CONTENT!
              if (e.key.length === 1 && !isEditing && !e.metaKey && !e.ctrlKey && !e.altKey) {
                const isIme =
                  e.key === 'Process' ||
                  Boolean((e as any).isComposing) ||
                  (e as any).keyCode === 229 ||
                  e.nativeEvent.isComposing;
                if (!isIme) {
                  e.preventDefault();
                  setIsEditingLocal(true);
                  setEditingNodeId(id, e.key);
                  setLabel(e.key);
                  requestAnimationFrame(() => {
                    if (inputRef.current) {
                      inputRef.current.focus({ preventScroll: true });
                      inputRef.current.setSelectionRange(1, 1);
                    }
                  });
                  return;
                }
              }

              // Tab: Spawn child node to the right
              if (e.key === 'Tab') {
                e.preventDefault();
                handleCommit();
                spawnChildNode(id);
                return;
              }

              // Enter: Spawn sibling if not editing, commit if editing
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!isEditing) {
                  handleCommit();
                  spawnSiblingNode(id);
                } else {
                  handleCommit();
                }
                return;
              }

              // Escape: Cancel edit, exit in-group editing, or deselect
              if (e.key === 'Escape') {
                e.preventDefault();
                if (isEditing) {
                  setLabel(data?.label || '');
                  setIsEditingLocal(false);
                  setEditingNodeId(null);
                } else {
                  const store = useProjectStore.getState();
                  if (store.editingGroupId) {
                    store.setEditingGroupId(null);
                  } else {
                    store.setSelectedNodes([]);
                  }
                }
                return;
              }

              // Delete / Backspace when not editing: delete selected node
              if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditing) {
                e.preventDefault();
                useProjectStore.getState().batchDelete([id], []);
                return;
              }

              // Alt + Arrow: Spawn directional node
              if (e.altKey && !e.metaKey && !e.ctrlKey) {
                const dirMap: Record<string, PlacementDirection> = {
                  ArrowUp: 'top',
                  ArrowDown: 'bottom',
                  ArrowLeft: 'left',
                  ArrowRight: 'right',
                };
                if (dirMap[e.key]) {
                  e.preventDefault();
                  spawnDirectionalNode(dirMap[e.key], id);
                  return;
                }
              }

              // Plain Arrow Keys when not editing: Directional Selection Jump
              if (!isEditing && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                  e.preventDefault();
                  navigateSelectionDirectionally(
                    e.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
                  );
                  return;
                }
              }

              // Undo / Redo & Cmd+Arrow Nudge
              if ((e.metaKey || e.ctrlKey) && !e.altKey) {
                if (!isEditing && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                  e.preventDefault();
                  nudgeSelectedNodes(e.key, e.shiftKey);
                  return;
                }
                const lowerKey = e.key.toLowerCase();
                if (lowerKey === 'z') {
                  e.preventDefault();
                  if (e.shiftKey) {
                    useProjectStore.getState().redo();
                  } else {
                    useProjectStore.getState().undo();
                  }
                  return;
                }
                if (lowerKey === 'y') {
                  e.preventDefault();
                  useProjectStore.getState().redo();
                  return;
                }
              }
            }}
            className={`w-full outline-none transition-all ${
              isEditing
                ? 'bg-transparent text-white text-xs px-1.5 py-0.5 rounded border border-cyan-400 pointer-events-auto caret-cyan-400 shadow-sm selection:bg-cyan-500/30'
                : 'bg-transparent border-none pointer-events-none caret-transparent leading-tight select-none shadow-none ring-0 focus:ring-0 focus:outline-none selection:bg-transparent selection:text-inherit'
            }`}
            style={{
              color: data?.color || '#f8fafc',
              fontSize: resolvedStyle.fontSize,
              fontWeight: data?.fontWeight || 'normal',
              textAlign: resolvedStyle.textAlign,
            }}
          />
        ) : !isLineShape || label ? (
          <span
            style={{
              color: data?.color || '#f8fafc',
              fontSize: resolvedStyle.fontSize,
              fontWeight: data?.fontWeight || 'normal',
              textAlign: resolvedStyle.textAlign,
            }}
            className="w-full select-none whitespace-pre-line leading-snug block break-words"
          >
            {label || 'Empty Node'}
          </span>
        ) : null}
      </div>

      {/* Unified Dual-Layer 4-Direction (+) Connection Handles — Centered precisely at border intersections */}
      <ConnectorHandles positions={handlePositions} onQuickAdd={handleQuickAdd} />
    </div>
  );
}

export default React.memo(ShapeNode);

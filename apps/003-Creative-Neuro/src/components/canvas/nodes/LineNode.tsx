/**
 * Creative-Neuro Canvas Subsystem - Standalone 1D Line Node Component
 * Path: src/components/canvas/nodes/LineNode.tsx
 *
 * Implements:
 * - Pure 1D line object (no text input, no text styling, no box selection ring, no 8-way resize handles)
 * - Outer container pointer-events-none + rotated SVG wide transparent hit-area (<line strokeWidth={18}>)
 * - Connector-style <defs><marker> arrowheads scaled by arrowSize
 * - Atomic Undo/Redo endpoint extension & rotation drag handlers
 */

import React, { useCallback } from 'react';
import { useStoreApi, type NodeProps } from '@xyflow/react';
import type { NeuroNodeData } from '../../../types/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { NodeFloatingActionBar } from '../NodeFloatingActionBar.tsx';
import { useSubCanvasContext } from './ResizeHandles.tsx';
import { computeLineEndpointDrag, snapLineRotationAngle } from '../../../engine/index.ts';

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

export function LineNode({
  id,
  data,
  selected,
  width,
  height,
}: NodeProps & { data: NeuroNodeData }) {
  const subCanvas = useSubCanvasContext();
  const storeApi = useStoreApi();
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const storeSelected = useProjectStore((s) => s.selectedNodeIds.includes(id));

  const isNodeSelected = Boolean(selected || storeSelected);
  const W = width || 160;
  const H = height || 32;
  const cy = H / 2;

  const lineStroke = data?.borderColor ?? data?.style?.borderColor ?? '#94a3b8';
  const lineStrokeWidth = data?.borderWidth ?? data?.style?.borderWidth ?? 2;
  const borderStyle = data?.borderStyle ?? data?.style?.borderStyle;
  const strokeDasharray =
    borderStyle === 'dashed'
      ? '6 4'
      : borderStyle === 'dotted'
      ? '2 3'
      : undefined;
  const opacity = data?.opacity ?? data?.style?.opacity ?? 1;
  const lineRotation = data?.rotation ?? data?.style?.rotation ?? 0;

  const arrowSize = data?.arrowSize ?? data?.style?.arrowSize ?? 10;
  const arrowStart = Boolean(data?.arrowStart ?? data?.style?.arrowStart);
  const arrowEnd = Boolean(data?.arrowEnd ?? data?.style?.arrowEnd);
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, '_');
  const markerId = `line-arrow-${safeId}`;

  const x1 = arrowStart ? Math.max(2, arrowSize * 0.4) : 1;
  const x2 = W - (arrowEnd ? Math.max(2, arrowSize * 0.4) : 1);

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
      style={{ width: W, height: H, opacity }}
      className="relative group pointer-events-none"
      data-testid={`line-node-${id}`}
    >
      {/* Floating Action Bar directly above line when single node is selected */}
      {!subCanvas && isNodeSelected && selectedNodeCount <= 1 && (
        <NodeFloatingActionBar nodeId={id} />
      )}

      {/* Rotated 1D Line SVG + Endpoint & Rotation Handles */}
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
          {(arrowStart || arrowEnd) && (
            <defs>
              <marker
                id={markerId}
                viewBox="0 0 12 12"
                refX="10"
                refY="6"
                markerWidth={arrowSize}
                markerHeight={arrowSize}
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path d="M 2 2 L 10 6 L 2 10 z" fill={lineStroke} />
              </marker>
            </defs>
          )}
          {/* Wide invisible hit-area so clicking anywhere along the line selects it at any angle */}
          <line
            x1={1}
            y1={cy}
            x2={W - 1}
            y2={cy}
            stroke="transparent"
            strokeWidth={18}
            strokeLinecap="round"
            className="pointer-events-auto cursor-pointer"
          />
          <line
            x1={x1}
            y1={cy}
            x2={x2}
            y2={cy}
            stroke={lineStroke}
            strokeWidth={lineStrokeWidth}
            strokeDasharray={strokeDasharray}
            strokeLinecap="round"
            markerStart={arrowStart ? `url(#${markerId})` : undefined}
            markerEnd={arrowEnd ? `url(#${markerId})` : undefined}
            className="pointer-events-none"
          />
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
            <div className="pointer-events-none absolute left-1/2 -top-5 -translate-x-1/2 w-px h-5 bg-cyan-400/70" />
            <div
              data-testid="line-handle-rotate"
              title="Drag to rotate (Shift locks 0°, 30°, 45°, 60°, 90°)"
              onMouseDown={handleLineRotateMouseDown}
              className="nodrag nopan pointer-events-auto absolute left-1/2 -top-7 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-slate-950 shadow cursor-grab active:cursor-grabbing z-30 hover:scale-125 transition-transform"
            />
          </>
        )}
      </div>
    </div>
  );
}

export default React.memo(LineNode);

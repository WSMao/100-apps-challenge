/**
 * Shared 8-Direction (4 edges + 4 corners) Node Resize Engine & Handles
 * Path: src/components/canvas/nodes/ResizeHandles.tsx
 */
import React, { useCallback, createContext, useContext } from 'react';
import { useStoreApi } from '@xyflow/react';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { computeResizeSnap, type SnapRect } from '../../../engine/index.ts';
import { resolveAbsoluteNodePos } from '../../../utils/frameContainment.ts';

export interface SubCanvasContextValue {
  isSubCanvas: true;
  getNodeBounds: (id: string) => ResizeBounds | undefined;
  resizeNode: (id: string, bounds: ResizeBounds) => void;
  updateNodeLabel: (id: string, label: string) => void;
}

export const SubCanvasContext = createContext<SubCanvasContextValue | null>(null);

export function useSubCanvasContext(): SubCanvasContextValue | null {
  return useContext(SubCanvasContext);
}

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export interface ResizeBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResizeConstraints {
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  shiftKey?: boolean;
}

export function computeResizedBounds(
  start: ResizeBounds,
  dir: ResizeDirection,
  dx: number,
  dy: number,
  constraints: ResizeConstraints = {}
): ResizeBounds {
  const minW = constraints.minWidth ?? 60;
  const minH = constraints.minHeight ?? 36;
  const maxW = constraints.maxWidth ?? 4000;
  const maxH = constraints.maxHeight ?? 4000;

  if (constraints.shiftKey && start.width > 0 && start.height > 0) {
    const aspect = start.width / start.height;
    const isE = dir.includes('e');
    const isW = dir.includes('w');
    const isS = dir.includes('s');
    const isN = dir.includes('n');

    let nextW = start.width;
    let nextH = start.height;

    if ((isE || isW) && !isN && !isS) {
      // Horizontal edge drag
      const rawW = isE ? start.width + dx : start.width - dx;
      const effMinW = Math.max(minW, minH * aspect);
      const effMaxW = Math.min(maxW, maxH * aspect);
      if (effMinW <= effMaxW) {
        nextW = Math.round(Math.min(effMaxW, Math.max(effMinW, rawW)));
        nextH = Math.min(maxH, Math.max(minH, Math.round(nextW / aspect)));
      } else {
        nextW = Math.round(Math.min(maxW, Math.max(minW, rawW)));
        nextH = Math.round(Math.min(maxH, Math.max(minH, nextW / aspect)));
      }
    } else if ((isN || isS) && !isE && !isW) {
      // Vertical edge drag
      const rawH = isS ? start.height + dy : start.height - dy;
      const effMinH = Math.max(minH, minW / aspect);
      const effMaxH = Math.min(maxH, maxW / aspect);
      if (effMinH <= effMaxH) {
        nextH = Math.round(Math.min(effMaxH, Math.max(effMinH, rawH)));
        nextW = Math.min(maxW, Math.max(minW, Math.round(nextH * aspect)));
      } else {
        nextH = Math.round(Math.min(maxH, Math.max(minH, rawH)));
        nextW = Math.round(Math.min(maxW, Math.max(minW, nextH * aspect)));
      }
    } else {
      // Corner drag: pick the axis with larger proportional change
      const rawW = isE ? start.width + dx : start.width - dx;
      const rawH = isS ? start.height + dy : start.height - dy;
      const scaleW = rawW / start.width;
      const scaleH = rawH / start.height;
      const chosenScale =
        Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH;

      const minScale = Math.max(minW / start.width, minH / start.height);
      const maxScale = Math.min(maxW / start.width, maxH / start.height);
      const clampedScale =
        minScale <= maxScale
          ? Math.min(maxScale, Math.max(minScale, chosenScale))
          : Math.max(0, chosenScale);

      nextW = Math.min(maxW, Math.max(minW, Math.round(start.width * clampedScale)));
      nextH = Math.min(maxH, Math.max(minH, Math.round(start.height * clampedScale)));
    }

    const nextX = isW ? Math.round(start.x + (start.width - nextW)) : start.x;
    const nextY = isN ? Math.round(start.y + (start.height - nextH)) : start.y;

    return { x: nextX, y: nextY, width: nextW, height: nextH };
  }

  let nextW = start.width;
  let nextH = start.height;
  let nextX = start.x;
  let nextY = start.y;

  if (dir.includes('e')) {
    nextW = Math.min(maxW, Math.max(minW, Math.round(start.width + dx)));
  }
  if (dir.includes('s')) {
    nextH = Math.min(maxH, Math.max(minH, Math.round(start.height + dy)));
  }
  if (dir.includes('w')) {
    nextW = Math.min(maxW, Math.max(minW, Math.round(start.width - dx)));
    nextX = Math.round(start.x + (start.width - nextW));
  }
  if (dir.includes('n')) {
    nextH = Math.min(maxH, Math.max(minH, Math.round(start.height - dy)));
    nextY = Math.round(start.y + (start.height - nextH));
  }

  return { x: nextX, y: nextY, width: nextW, height: nextH };
}

export interface UseNodeResizeOptions extends ResizeConstraints {
  id: string;
  defaultWidth: number;
  defaultHeight: number;
  disabled?: boolean;
  onResizeStep?: (deltaPos: { dx: number; dy: number }) => void;
  onResizeEnd?: (hasResized: boolean) => void;
}

export function useNodeResize({
  id,
  defaultWidth,
  defaultHeight,
  minWidth = 60,
  minHeight = 36,
  maxWidth = 4000,
  maxHeight = 4000,
  disabled = false,
  onResizeStep,
  onResizeEnd,
}: UseNodeResizeOptions) {
  const storeApi = useStoreApi();
  const subCanvas = useSubCanvasContext();

  return useCallback(
    (e: React.MouseEvent, dir: ResizeDirection) => {
      if (e.button !== 0 || disabled) return;
      e.stopPropagation();
      e.preventDefault();

      if (subCanvas) {
        const startBounds = subCanvas.getNodeBounds(id);
        if (!startBounds) return;
        const startX = e.clientX;
        const startY = e.clientY;
        const startW = startBounds.width || defaultWidth;
        const startH = startBounds.height || defaultHeight;
        const startPosX = startBounds.x;
        const startPosY = startBounds.y;
        let prevPosX = startPosX;
        let prevPosY = startPosY;
        let lastNext = { x: startPosX, y: startPosY, width: startW, height: startH };

        const onMouseMove = (moveEvent: MouseEvent) => {
          const rfTransform = storeApi.getState().transform;
          const zoom = rfTransform && rfTransform[2] ? rfTransform[2] : 1;
          const dx = (moveEvent.clientX - startX) / zoom;
          const dy = (moveEvent.clientY - startY) / zoom;

          const next = computeResizedBounds(
            { x: startPosX, y: startPosY, width: startW, height: startH },
            dir,
            dx,
            dy,
            { minWidth, minHeight, maxWidth, maxHeight, shiftKey: moveEvent.shiftKey }
          );
          lastNext = next;
          subCanvas.resizeNode(id, next);

          const deltaPosX = next.x - prevPosX;
          const deltaPosY = next.y - prevPosY;
          prevPosX = next.x;
          prevPosY = next.y;
          if (deltaPosX !== 0 || deltaPosY !== 0) {
            onResizeStep?.({ dx: deltaPosX, dy: deltaPosY });
          }
        };

        const onMouseUp = () => {
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', onMouseUp);
          const hasResized =
            lastNext.width !== startW ||
            lastNext.height !== startH ||
            lastNext.x !== startPosX ||
            lastNext.y !== startPosY;
          onResizeEnd?.(hasResized);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onMouseUp);
        return;
      }

      const state = useProjectStore.getState();
      const targetNode = state.nodes[id];
      if (!targetNode) return;

      if (!state.selectedNodeIds.includes(id)) {
        state.setSelectedNodes([id]);
        state.setSelectedEdges([]);
      }

      const startX = e.clientX;
      const startY = e.clientY;
      const startW = targetNode.width || defaultWidth;
      const startH = targetNode.height || defaultHeight;
      const startPosX = targetNode.position.x;
      const startPosY = targetNode.position.y;
      let prevPosX = startPosX;
      let prevPosY = startPosY;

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

      const onMouseMove = (moveEvent: MouseEvent) => {
        const rfTransform = storeApi.getState().transform;
        const zoom = rfTransform && rfTransform[2] ? rfTransform[2] : 1;
        const dx = (moveEvent.clientX - startX) / zoom;
        const dy = (moveEvent.clientY - startY) / zoom;

        const rawNext = computeResizedBounds(
          { x: startPosX, y: startPosY, width: startW, height: startH },
          dir,
          dx,
          dy,
          { minWidth, minHeight, maxWidth, maxHeight, shiftKey: moveEvent.shiftKey }
        );

        const curState = useProjectStore.getState();
        const curNode = curState.nodes[id];
        const curAbsOffset =
          curNode?.parentId && curState.nodes[curNode.parentId]
            ? resolveAbsoluteNodePos(curState.nodes[curNode.parentId], curState.nodes)
            : { x: 0, y: 0 };
        const absOffsetX = curAbsOffset.x;
        const absOffsetY = curAbsOffset.y;

        let next = rawNext;
        let nextGuides: ReturnType<typeof computeResizeSnap>['guides'] = [];

        if (!moveEvent.shiftKey) {
          const activePage = curState.pages[curState.activePageId];
          const pageNodeIds = activePage?.nodeIds ?? Object.keys(curState.nodes);
          const otherRects: SnapRect[] = [];
          for (const nid of pageNodeIds) {
            if (nid === id) continue;
            const n = curState.nodes[nid];
            if (!n || n.hidden || n.type === 'freehand' || n.parentId === id) continue;
            const nAbs = resolveAbsoluteNodePos(n, curState.nodes);
            otherRects.push({
              id: n.id,
              x: nAbs.x,
              y: nAbs.y,
              width: n.width ?? n.measured?.width ?? 160,
              height: n.height ?? n.measured?.height ?? 60,
            });
          }

          const snapped = computeResizeSnap(
            {
              x: rawNext.x + absOffsetX,
              y: rawNext.y + absOffsetY,
              width: rawNext.width,
              height: rawNext.height,
            },
            dir,
            otherRects,
            { minWidth, minHeight, maxWidth, maxHeight },
            { snapThreshold: 6, gridSize: 16 }
          );

          next = {
            x: snapped.bounds.x - absOffsetX,
            y: snapped.bounds.y - absOffsetY,
            width: snapped.bounds.width,
            height: snapped.bounds.height,
          };
          nextGuides = snapped.guides;
        }

        const deltaPosX = next.x - prevPosX;
        const deltaPosY = next.y - prevPosY;
        prevPosX = next.x;
        prevPosY = next.y;

        useProjectStore.setState((s) => {
          const n = s.nodes[id];
          if (!n) return;
          n.width = next.width;
          n.height = next.height;
          n.position = { x: next.x, y: next.y };
          n.measured = { width: next.width, height: next.height };
          s.alignmentGuides = nextGuides;
        });

        if (deltaPosX !== 0 || deltaPosY !== 0) {
          onResizeStep?.({ dx: deltaPosX, dy: deltaPosY });
        }
      };

      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);

        useProjectStore.setState((s) => {
          s.isResizing = false;
          s.alignmentGuides = [];
          const page = s.pages[s.activePageId];
          if (page) page.updatedAt = Date.now();
          s.project.updatedAt = Date.now();
        });

        const endState = useProjectStore.getState();
        const endNode = endState.nodes[id];
        const hasResized = Boolean(
          endNode &&
            (endNode.width !== startW ||
              endNode.height !== startH ||
              endNode.position.x !== startPosX ||
              endNode.position.y !== startPosY)
        );

        onResizeEnd?.(hasResized);

        useProjectStore.temporal.getState().resume();
        if (hasResized) {
          useProjectStore.temporal.setState((t) => {
            const pastStates = [...t.pastStates, startSnapshot];
            if (pastStates.length > 100) pastStates.shift();
            return {
              pastStates,
              futureStates: [],
            };
          });
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [
      id,
      defaultWidth,
      defaultHeight,
      minWidth,
      minHeight,
      maxWidth,
      maxHeight,
      disabled,
      storeApi,
      subCanvas,
      onResizeStep,
      onResizeEnd,
    ]
  );
}

export interface ResizeHandlesProps {
  isSelected: boolean;
  testIdPrefix: string;
  onResizeMouseDown: (e: React.MouseEvent, dir: ResizeDirection) => void;
  disabled?: boolean;
  hoverGroupClassName?: string;
}

const CORNER_CLASS_BASE =
  'nodrag nopan pointer-events-auto absolute w-4 h-4 z-30 flex items-center justify-center transition-opacity';

export const ResizeHandles: React.FC<ResizeHandlesProps> = ({
  isSelected,
  testIdPrefix,
  onResizeMouseDown,
  disabled = false,
  hoverGroupClassName = 'group-hover:opacity-100',
}) => {
  if (disabled) return null;

  const visibilityClass = isSelected ? 'opacity-100' : `opacity-0 ${hoverGroupClassName}`;

  return (
    <>
      {/* 4 Edge Resize Strips */}
      <div
        data-testid={`${testIdPrefix}-resize-n`}
        onMouseDown={(e) => onResizeMouseDown(e, 'n')}
        className="nodrag nopan pointer-events-auto absolute -top-1.5 left-3 right-3 h-3 cursor-ns-resize z-20 rounded-full hover:bg-cyan-400/30 transition-colors"
      />
      <div
        data-testid={`${testIdPrefix}-resize-s`}
        onMouseDown={(e) => onResizeMouseDown(e, 's')}
        className="nodrag nopan pointer-events-auto absolute -bottom-1.5 left-3 right-3 h-3 cursor-ns-resize z-20 rounded-full hover:bg-cyan-400/30 transition-colors"
      />
      <div
        data-testid={`${testIdPrefix}-resize-w`}
        onMouseDown={(e) => onResizeMouseDown(e, 'w')}
        className="nodrag nopan pointer-events-auto absolute -left-1.5 top-3 bottom-3 w-3 cursor-ew-resize z-20 rounded-full hover:bg-cyan-400/30 transition-colors"
      />
      <div
        data-testid={`${testIdPrefix}-resize-e`}
        onMouseDown={(e) => onResizeMouseDown(e, 'e')}
        className="nodrag nopan pointer-events-auto absolute -right-1.5 top-3 bottom-3 w-3 cursor-ew-resize z-20 rounded-full hover:bg-cyan-400/30 transition-colors"
      />

      {/* 4 Corner Resize Handles */}
      <div
        data-testid={`${testIdPrefix}-resize-nw`}
        onMouseDown={(e) => onResizeMouseDown(e, 'nw')}
        className={`${CORNER_CLASS_BASE} -top-2 -left-2 cursor-nwse-resize ${visibilityClass}`}
      >
        <div className="w-2.5 h-2.5 rounded-sm bg-cyan-400 border border-slate-900 shadow-sm" />
      </div>
      <div
        data-testid={`${testIdPrefix}-resize-ne`}
        onMouseDown={(e) => onResizeMouseDown(e, 'ne')}
        className={`${CORNER_CLASS_BASE} -top-2 -right-2 cursor-nesw-resize ${visibilityClass}`}
      >
        <div className="w-2.5 h-2.5 rounded-sm bg-cyan-400 border border-slate-900 shadow-sm" />
      </div>
      <div
        data-testid={`${testIdPrefix}-resize-sw`}
        onMouseDown={(e) => onResizeMouseDown(e, 'sw')}
        className={`${CORNER_CLASS_BASE} -bottom-2 -left-2 cursor-nesw-resize ${visibilityClass}`}
      >
        <div className="w-2.5 h-2.5 rounded-sm bg-cyan-400 border border-slate-900 shadow-sm" />
      </div>
      <div
        data-testid={`${testIdPrefix}-resize-se`}
        onMouseDown={(e) => onResizeMouseDown(e, 'se')}
        className={`${CORNER_CLASS_BASE} -bottom-2 -right-2 cursor-nwse-resize ${visibilityClass}`}
      >
        <div className="w-2.5 h-2.5 rounded-sm bg-cyan-400 border border-slate-900 shadow-sm" />
      </div>
    </>
  );
};

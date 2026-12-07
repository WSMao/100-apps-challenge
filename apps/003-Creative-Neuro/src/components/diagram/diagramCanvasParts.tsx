/**
 * Creative-Neuro Diagram canvas leaf parts
 * Path: src/components/diagram/diagramCanvasParts.tsx
 *
 * Small presentational pieces of the Diagram canvas (container surface style, draggable Connector bar,
 * Freehand stroke body). Extracted from DiagramViewportCanvas.tsx without behaviour change.
 */

import React from 'react';
import { getStroke } from 'perfect-freehand';
import type { NeuroNode, NeuroNodeData, Point } from '../../types/index.ts';
import { ScopedEdgeFloatingActionBar, type EdgeBarScope } from '../canvas/edges/EdgeFloatingActionBar.tsx';
import { useDraggableFloatingBar } from '../canvas/hooks/useDraggableFloatingBar.ts';
import { getSvgPathFromStroke } from '../canvas/freehand/FreehandOverlay.tsx';

export const HEADER_HEIGHT = 34;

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

/** Freehand stroke: perfect-freehand outline of the stored points, following the node position. */
/**
 * Diagram connector Floating Action Bar with the Page's drag handle: before a manual drag it follows the
 * connector's label anchor; after, it locks at the dragged world coordinate (world layer is scaled, so
 * pointer deltas are divided by the measured world scale) until it unmounts. Keyed per selection.
 */
export const DraggableDiagramEdgeBar: React.FC<{
  diagramId: string;
  anchor: Point;
  zoom: number;
  scope: EdgeBarScope;
  edgeIds: string[];
}> = ({ diagramId, anchor, zoom, scope, edgeIds }) => {
  const { currentPos, onDragHandleMouseDown } = useDraggableFloatingBar({
    anchor: { x: anchor.x, y: anchor.y - 56 },
    zoom,
  });
  return (
    <div
      data-testid={`diagram-inner-floating-bar-${diagramId}`}
      className="absolute z-40"
      style={{ left: currentPos.x, top: currentPos.y, width: 'max-content', transform: 'translateX(-50%)' }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <ScopedEdgeFloatingActionBar scope={scope} edgeIds={edgeIds} onDragHandleMouseDown={onDragHandleMouseDown} />
    </div>
  );
};

export const FreehandBody: React.FC<{ node: NeuroNode }> = ({ node }) => {
  const pts = (node.data?.points || []) as Array<[number, number, number?]>;
  if (pts.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
  }
  const size = node.data?.strokeWidth || 6;
  const outline = getSvgPathFromStroke(
    getStroke(pts as unknown as number[][], {
      size,
      thinning: 0.5,
      smoothing: 0.5,
      streamline: 0.5,
      simulatePressure: true,
    })
  );
  const color = node.data?.color || node.data?.strokeColor || '#6366f1';
  return (
    <svg className="absolute overflow-visible pointer-events-none" width={1} height={1}>
      <g transform={`translate(${node.position.x - minX - node.position.x}, ${node.position.y - minY - node.position.y})`}>
        <path d={outline} fill={color} opacity={0.9} />
      </g>
    </svg>
  );
};

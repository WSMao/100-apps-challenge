/**
 * Shared Dual-Layer 4-Edge Connector Handles
 * Path: src/components/canvas/nodes/ConnectorHandles.tsx
 *
 * Renders an invisible 24x24 target Handle and a hover-revealed 20x20 (+) source
 * Handle on each of the 4 edges (top, right, bottom, left), centered precisely
 * at the border intersection.
 */

import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { Plus } from 'lucide-react';
import type { PlacementDirection } from '../../../engine/index.ts';

export interface HandleIntersectionMap {
  top: { x: number | string; y: number | string };
  right: { x: number | string; y: number | string };
  bottom: { x: number | string; y: number | string };
  left: { x: number | string; y: number | string };
}

const DEFAULT_RECT_POSITIONS: HandleIntersectionMap = {
  top: { x: '50%', y: 0 },
  right: { x: '100%', y: '50%' },
  bottom: { x: '50%', y: '100%' },
  left: { x: 0, y: '50%' },
};

const HANDLE_DIRECTIONS: ReadonlyArray<{
  id: PlacementDirection;
  position: Position;
  title: string;
}> = [
  { id: 'top', position: Position.Top, title: 'Click to add up, or drag to connect' },
  { id: 'right', position: Position.Right, title: 'Click to add right, or drag to connect' },
  { id: 'bottom', position: Position.Bottom, title: 'Click to add down, or drag to connect' },
  { id: 'left', position: Position.Left, title: 'Click to add left, or drag to connect' },
];

export interface ConnectorHandlesProps {
  positions?: HandleIntersectionMap;
  onQuickAdd: (direction: PlacementDirection) => void;
}

function toCssCoord(value: number | string): string | number {
  return typeof value === 'number' ? `${value}px` : value;
}

export const ConnectorHandles: React.FC<ConnectorHandlesProps> = ({
  positions = DEFAULT_RECT_POSITIONS,
  onQuickAdd,
}) => {
  return (
    <>
      {HANDLE_DIRECTIONS.map(({ id, position }) => {
        const coord = positions[id];
        return (
          <Handle
            key={`target-${id}`}
            type="target"
            position={position}
            id={id}
            style={{
              left: toCssCoord(coord.x),
              top: toCssCoord(coord.y),
              right: 'auto',
              bottom: 'auto',
              transform: 'translate(-50%, -50%)',
              translate: 'none',
            }}
            className="!w-6 !h-6 !bg-transparent !border-0 !opacity-0 !z-10 !pointer-events-auto"
          />
        );
      })}

      {HANDLE_DIRECTIONS.map(({ id, position, title }) => {
        const coord = positions[id];
        return (
          <Handle
            key={`source-${id}`}
            type="source"
            position={position}
            id={id}
            onClick={(e) => {
              e.stopPropagation();
              onQuickAdd(id);
            }}
            title={title}
            style={{
              left: toCssCoord(coord.x),
              top: toCssCoord(coord.y),
              right: 'auto',
              bottom: 'auto',
              transform: 'translate(-50%, -50%)',
              translate: 'none',
            }}
            className="!w-5 !h-5 !bg-indigo-600 hover:!bg-indigo-500 !text-white !rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-md z-30 cursor-crosshair !border !border-white/30 !pointer-events-auto"
          >
            <Plus className="w-3.5 h-3.5 pointer-events-none" />
          </Handle>
        );
      })}
    </>
  );
};

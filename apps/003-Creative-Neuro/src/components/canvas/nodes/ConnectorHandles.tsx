/**
 * Shared Dual-Layer 4-Edge Connector Handles
 * Path: src/components/canvas/nodes/ConnectorHandles.tsx
 *
 * Renders an invisible 24x24 target Handle and a hover-revealed 20x20 (+) source
 * Handle on each of the 4 edges (top, right, bottom, left), centered precisely
 * at the border intersection.
 */

import React from 'react';
import { Handle, Position, useNodeId } from '@xyflow/react';
import { Plus } from 'lucide-react';
import { isConnectorEndpointNode, type PlacementDirection } from '../../../engine/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { messages, useMessages } from '../../../i18n/index.ts';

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
  { id: 'top', position: Position.Top, get title() { return messages().canvas.addUp; } },
  { id: 'right', position: Position.Right, get title() { return messages().canvas.addRight; } },
  { id: 'bottom', position: Position.Bottom, get title() { return messages().canvas.addDown; } },
  { id: 'left', position: Position.Left, get title() { return messages().canvas.addLeft; } },
];

export interface ConnectorHandlesProps {
  positions?: HandleIntersectionMap;
  onQuickAdd: (direction: PlacementDirection) => void;
}

function toCssCoord(value: number | string): string | number {
  return typeof value === 'number' ? `${value}px` : value;
}

/**
 * True while a Connector touching `nodeId` is selected on the Page (shared rule, ADR-0006): the node's
 * hover `+` handles AND its resize handles stand down so they can never cover the endpoint handle.
 */
export function useIsConnectorEndpointNode(nodeId: string | null | undefined): boolean {
  return useProjectStore((s) =>
    nodeId ? isConnectorEndpointNode(nodeId, s.selectedEdgeIds, (eid) => s.edges[eid]) : false
  );
}

export const ConnectorHandles: React.FC<ConnectorHandlesProps> = ({
  positions = DEFAULT_RECT_POSITIONS,
  onQuickAdd,
}) => {
  const m = useMessages();
  const nodeId = useNodeId();
  // While a Connector touching this node is selected, its endpoint handles must win every hit-test:
  // drop the hover `+` and the invisible target handles of this node (shared rule, ADR-0006).
  const suppressed = useIsConnectorEndpointNode(nodeId);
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
            className={`!w-6 !h-6 !bg-transparent !border-0 !opacity-0 !z-10 ${
              suppressed ? '!pointer-events-none' : '!pointer-events-auto'
            }`}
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
            className={`!w-5 !h-5 !bg-indigo-600 hover:!bg-indigo-500 !text-white !rounded-full flex items-center justify-center opacity-0 ${
              suppressed ? '' : 'group-hover:opacity-100'
            } transition-opacity duration-150 shadow-md z-30 cursor-crosshair !border !border-white/30 ${
              suppressed ? '!pointer-events-none' : '!pointer-events-auto'
            }`}
          >
            <Plus className="w-3.5 h-3.5 pointer-events-none" />
          </Handle>
        );
      })}
    </>
  );
};

/**
 * Creative-Neuro Standalone MindMap Container Node (Page React Flow Adapter)
 */

import React, { useCallback } from 'react';
import type { NodeProps } from '@xyflow/react';
import type { NeuroNode, NeuroNodeData } from '../../types/index.ts';
import type { PlacementDirection } from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { ConnectorHandles } from '../canvas/nodes/ConnectorHandles.tsx';
import { quickAddDirectionalNode } from '../canvas/nodes/ShapeNode.tsx';
import {
  useNodeResize,
  type ResizeDirection,
} from '../canvas/nodes/ResizeHandles.tsx';
import {
  MindMapContainerBox,
  resolveMindMapSurfaceStyle,
  type MindMapSurfaceStyle,
} from './MindMapViewportCanvas.tsx';

export { resolveMindMapSurfaceStyle, MindMapContainerBox, type MindMapSurfaceStyle };

const MIN_MINDMAP_WIDTH = 260;
const MIN_MINDMAP_HEIGHT = 180;

export const MindMapNode: React.FC<NodeProps> = ({
  id,
  data: rawData,
  selected,
  width = 520,
  height = 340,
}) => {
  const data = rawData as unknown as NeuroNodeData;
  const themeMode = useProjectStore((s) => s.themeMode);
  const storeNode = useProjectStore((s) => s.nodes[id]);
  const isStoreSelected = useProjectStore((s) => s.selectedNodeIds.includes(id));

  const effectiveNode: NeuroNode = storeNode || {
    id,
    type: 'mindmap',
    position: { x: 0, y: 0 },
    width,
    height,
    data,
  };

  const handleResizeMouseDown = useNodeResize({
    id,
    defaultWidth: width,
    defaultHeight: height,
    minWidth: MIN_MINDMAP_WIDTH,
    minHeight: MIN_MINDMAP_HEIGHT,
    maxWidth: 3200,
    maxHeight: 2400,
    disabled: Boolean(effectiveNode.locked || effectiveNode.data?.locked),
  });

  const handleMouseDownResize = useCallback(
    (e: React.MouseEvent, dir: ResizeDirection) => {
      handleResizeMouseDown(e, dir);
    },
    [handleResizeMouseDown]
  );

  const handleQuickAdd = useCallback(
    (direction: PlacementDirection) => {
      quickAddDirectionalNode(id, direction);
    },
    [id]
  );

  const isOuterSelected = Boolean(selected || isStoreSelected);

  return (
    <div className="relative group group/mmframe">
      <ConnectorHandles onQuickAdd={handleQuickAdd} />

      <MindMapContainerBox
        node={effectiveNode}
        mindmapPath={[id]}
        isOuterSelected={isOuterSelected}
        isDark={themeMode === 'dark'}
        onResizeMouseDown={handleMouseDownResize}
        showPageActionBar={true}
      />
    </div>
  );
};

export default MindMapNode;

/**
 * Creative-Neuro Standalone MindMap Container Node (Page React Flow Adapter)
 */

import React, { useCallback } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { NeuroNode, NeuroNodeData } from '../../types/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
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

  const isOuterSelected = Boolean(selected || isStoreSelected);

  return (
    <div className="relative group/mmframe">
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        style={{
          left: '50%',
          top: 0,
          right: 'auto',
          bottom: 'auto',
          transform: 'translate(-50%, -50%)',
          translate: 'none',
        }}
        className="!w-3.5 !h-3.5 !bg-indigo-500 !border-2 !border-white dark:!border-slate-900 !rounded-full opacity-0 group-hover/mmframe:opacity-100 transition-opacity !z-20"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        style={{
          left: '100%',
          top: '50%',
          right: 'auto',
          bottom: 'auto',
          transform: 'translate(-50%, -50%)',
          translate: 'none',
        }}
        className="!w-3.5 !h-3.5 !bg-indigo-500 !border-2 !border-white dark:!border-slate-900 !rounded-full opacity-0 group-hover/mmframe:opacity-100 transition-opacity !z-20"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom"
        style={{
          left: '50%',
          top: '100%',
          right: 'auto',
          bottom: 'auto',
          transform: 'translate(-50%, -50%)',
          translate: 'none',
        }}
        className="!w-3.5 !h-3.5 !bg-indigo-500 !border-2 !border-white dark:!border-slate-900 !rounded-full opacity-0 group-hover/mmframe:opacity-100 transition-opacity !z-20"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left"
        style={{
          left: 0,
          top: '50%',
          right: 'auto',
          bottom: 'auto',
          transform: 'translate(-50%, -50%)',
          translate: 'none',
        }}
        className="!w-3.5 !h-3.5 !bg-indigo-500 !border-2 !border-white dark:!border-slate-900 !rounded-full opacity-0 group-hover/mmframe:opacity-100 transition-opacity !z-20"
      />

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

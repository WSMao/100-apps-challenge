/**
 * Creative-Neuro Canvas Subsystem - Standalone Diagram Container Node (Page React Flow Adapter)
 * Path: src/components/canvas/nodes/DiagramNode.tsx
 */

import React, { useCallback } from 'react';
import type { NodeProps } from '@xyflow/react';
import type {
  NeuroNode,
  NeuroEdge,
  NeuroNodeData,
  FlowDirection,
  MindMapDirection,
} from '../../../types/index.ts';
import {
  DiagramPipeline,
  calculateElkLayoutSync,
  calculateMindMapLayout,
  serializeMindMapMermaid,
  type PlacementDirection,
} from '../../../engine/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { ConnectorHandles } from './ConnectorHandles.tsx';
import { quickAddDirectionalNode } from './ShapeNode.tsx';
import {
  useNodeResize,
  type ResizeDirection,
} from './ResizeHandles.tsx';
import {
  DiagramContainerBox,
  resolveDiagramContainerSurfaceStyle,
  type DiagramContainerSurfaceStyle,
} from '../../diagram/DiagramViewportCanvas.tsx';

export {
  DiagramContainerBox,
  resolveDiagramContainerSurfaceStyle,
  type DiagramContainerSurfaceStyle,
};

const MIN_DIAGRAM_WIDTH = 260;
const MIN_DIAGRAM_HEIGHT = 180;

export interface DiagramSurfaceStyle {
  isTransparentMindMap: boolean;
  hasCustomBg: boolean;
  hasCustomBorder: boolean;
  backgroundColor?: string;
  borderColor?: string;
  previewNodeFill: string;
  previewNodeStroke: string;
  previewTextColor: string;
  previewEdgeColor: string;
}

/**
 * Legacy surface helper retained for mindmapMode compatibility tests.
 */
export function resolveDiagramSurfaceStyle(
  data: Partial<NeuroNodeData> | undefined,
  isMindMap: boolean,
  themeMode: 'light' | 'dark'
): DiagramSurfaceStyle {
  const hasCustomBg = Boolean(
    data?.backgroundColor && data.backgroundColor !== 'transparent'
  );
  const hasCustomBorder = Boolean(
    data?.borderColor && data.borderColor !== 'transparent'
  );
  const isTransparentMindMap = isMindMap && !hasCustomBg && !hasCustomBorder;
  const isDark = themeMode === 'dark';

  const useLightPreview = isMindMap && !hasCustomBg && !isDark;

  return {
    isTransparentMindMap,
    hasCustomBg,
    hasCustomBorder,
    backgroundColor: hasCustomBg ? data?.backgroundColor : undefined,
    borderColor: hasCustomBorder ? data?.borderColor : undefined,
    previewNodeFill: useLightPreview ? '#ffffff' : '#1e293b',
    previewNodeStroke: useLightPreview ? '#94a3b8' : '#475569',
    previewTextColor: useLightPreview ? '#0f172a' : '#e2e8f0',
    previewEdgeColor: useLightPreview ? '#4f46e5' : '#6366f1',
  };
}

/**
 * Legacy one-shot Auto Layout helper retained for mindmapMode compatibility tests.
 */
export function runDiagramNodeAutoLayout(
  data: Partial<NeuroNodeData> | undefined
): Partial<NeuroNodeData> {
  const mermaidCode =
    data?.mermaidCode || 'flowchart TD\n  Start([Start]) --> End([End])';
  const isMindMap =
    data?.diagramKind === 'mindmap' || mermaidCode.trimStart().startsWith('mindmap');
  const compiled = DiagramPipeline.compile({
    mermaidCode,
    savedSubNodes: data?.customData?.subNodes as NeuroNode[] | undefined,
    savedSubEdges: data?.customData?.subEdges as NeuroEdge[] | undefined,
    direction: data?.diagramOrientation as FlowDirection | undefined,
    diagramKind: isMindMap ? 'mindmap' : 'flowchart',
    mindMapDirection: (data?.mindMapDirection as MindMapDirection) || 'radial',
    continuousLayout: true,
  });

  if (isMindMap) {
    const res = calculateMindMapLayout(compiled.nodes, compiled.edges, {
      direction: (data?.mindMapDirection as MindMapDirection) || 'radial',
    });
    return {
      customData: {
        ...data?.customData,
        subNodes: res.nodes,
        subEdges: res.edges,
      },
      mermaidCode: serializeMindMapMermaid(res.nodes, res.edges, res.rootId || undefined),
    };
  }

  const layoutResult = calculateElkLayoutSync(compiled.nodes, compiled.edges, {
    direction: (data?.diagramOrientation as FlowDirection) || 'TB',
  });
  return {
    customData: {
      ...data?.customData,
      subNodes: layoutResult.nodes,
      subEdges: layoutResult.edges,
    },
  };
}

export const DiagramNode: React.FC<NodeProps> = ({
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
    type: 'diagram',
    position: { x: 0, y: 0 },
    width,
    height,
    data,
  };

  const handleResizeMouseDown = useNodeResize({
    id,
    defaultWidth: width,
    defaultHeight: height,
    minWidth: MIN_DIAGRAM_WIDTH,
    minHeight: MIN_DIAGRAM_HEIGHT,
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
    <div className="relative group group/diagramframe">
      <ConnectorHandles onQuickAdd={handleQuickAdd} />

      <DiagramContainerBox
        node={effectiveNode}
        isOuterSelected={isOuterSelected}
        isDark={themeMode === 'dark'}
        onResizeMouseDown={handleMouseDownResize}
        showPageActionBar={true}
      />
    </div>
  );
};

export default DiagramNode;

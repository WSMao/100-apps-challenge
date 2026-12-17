/**
 * Creative-Neuro Standalone MindMap Inner Multi-Type Node & Edge Renderers
 * Zero-ReactFlow-hook implementation supporting Page Direct Editing, Focus Modal,
 * and arbitrary-depth nested MindMaps.
 */

import { PendingImageOverlay } from '../aiImage/PendingImageOverlay.tsx';
import { openGenerateImageDialog } from '../aiImage/generateImageDialogState.ts';
import type { ImageScope } from '../../aiImages/index.ts';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Link2,
  Maximize2,
  Upload,
  Workflow,
  Trash2,
  ArrowRight,
  Spline,
  Sparkles,
} from 'lucide-react';
import type {
  EdgeRoutingType,
  MindMapBoundary,
  MindMapDocument,
  MindMapThemeConfig,
  MindMapThemeLevelStyle,
  NeuroEdge,
  NeuroEdgeData,
  NeuroNode,
  NeuroNodeData,
  Point,
  ShapeType,
} from '../../types/index.ts';
import {
  DiagramPipeline,
  MINDMAP_THEME_PRESETS,
  buildMindMapEdgePath,
  computeMindMapBoundaryBounds,
  computeNodePortPoint,
  getConnectorControlHandles,
  projectPointOntoPolyline,
  projectPointToNodePerimeter,
  updateSmoothstepSegment,
  type MindMapEdgePathGeometry,
} from '../../engine/index.ts';
import {
  importImageFile,
  isImageFile,
  isImageUrlCandidate,
  resolveImageSource,
} from '../../utils/imageImport.ts';
import {
  ResizeHandles,
  type ResizeDirection,
} from '../canvas/nodes/ResizeHandles.tsx';
import { messages, mindMapThemeName, useMessages } from '../../i18n/index.ts';

export const MINDMAP_SHAPE_OPTIONS: { shape: ShapeType; label: string }[] = [
  { shape: 'rounded', get label() { return messages().mindmap.rounded; } },
  { shape: 'rectangle', get label() { return messages().mindmap.rectangle; } },
  { shape: 'pill', get label() { return messages().mindmap.pill; } },
  { shape: 'diamond', get label() { return messages().mindmap.diamond; } },
  { shape: 'circle', get label() { return messages().mindmap.circle; } },
  { shape: 'hexagon', get label() { return messages().mindmap.hexagon; } },
  { shape: 'cylinder', get label() { return messages().mindmap.cylinder; } },
  { shape: 'subroutine', get label() { return messages().mindmap.subroutine; } },
];

export const MINDMAP_INNER_COLOR_SWATCHES = [
  { label: 'Default', bg: '#ffffff', border: '#94a3b8', color: '#0f172a' },
  { label: 'Indigo', bg: '#4f46e5', border: '#4338ca', color: '#ffffff' },
  { label: 'Sky', bg: '#e0f2fe', border: '#0284c7', color: '#0c4a6e' },
  { label: 'Emerald', bg: '#d1fae5', border: '#059669', color: '#064e3b' },
  { label: 'Amber', bg: '#fef3c7', border: '#d97706', color: '#78350f' },
  { label: 'Rose', bg: '#ffe4e6', border: '#e11d48', color: '#881337' },
  { label: 'Slate', bg: '#1e293b', border: '#475569', color: '#f8fafc' },
  { label: 'Clear', bg: 'transparent', border: 'transparent', color: '#0f172a' },
];

export function renderInnerShapeBackdrop(
  shapeType: ShapeType | undefined,
  bg: string,
  border: string,
  strokeWidth: number,
  borderStyle: 'solid' | 'dashed' | 'dotted'
): React.ReactNode {
  const dashArray =
    borderStyle === 'dashed'
      ? '6 4'
      : borderStyle === 'dotted'
      ? '2 3'
      : undefined;

  if (shapeType === 'diamond') {
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <polygon
          points="50,3 97,50 50,97 3,50"
          fill={bg}
          stroke={border}
          strokeWidth={strokeWidth * 1.4}
          strokeDasharray={dashArray}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  if (shapeType === 'hexagon') {
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <polygon
          points="15,4 85,4 97,50 85,96 15,96 3,50"
          fill={bg}
          stroke={border}
          strokeWidth={strokeWidth * 1.3}
          strokeDasharray={dashArray}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  if (shapeType === 'cylinder' || shapeType === 'database') {
    return (
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <path
          d="M 4,18 C 4,8 96,8 96,18 L 96,82 C 96,92 4,92 4,82 Z"
          fill={bg}
          stroke={border}
          strokeWidth={strokeWidth * 1.2}
          strokeDasharray={dashArray}
          vectorEffect="non-scaling-stroke"
        />
        <ellipse
          cx="50"
          cy="18"
          rx="46"
          ry="10"
          fill={bg}
          stroke={border}
          strokeWidth={strokeWidth * 1.1}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    );
  }
  return null;
}

const MindMapInnerImageBody: React.FC<{
  node: NeuroNode;
  isDark: boolean;
  imageScope?: ImageScope;
  isReading?: boolean;
  projectId?: string;
  onUpdateImageData?: (
    patch: Partial<NeuroNodeData>,
    dims?: { width: number; height: number }
  ) => void;
}> = ({ node, isDark, isReading = false, projectId = 'default', onUpdateImageData, imageScope }) => {
  const m = useMessages();
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    node.data.src || null
  );
  const [showUrlPrompt, setShowUrlPrompt] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [loadError, setLoadError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    void resolveImageSource(node.data).then((url) => {
      if (!cancelled) setResolvedUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [node.data.assetId, node.data.src]);

  const handleFileUpload = async (file: File) => {
    if (!onUpdateImageData || !isImageFile(file)) return;
    const imported = await importImageFile(file, projectId);
    const dims = { width: imported.naturalWidth, height: imported.naturalHeight };
    const targetW = Math.min(280, Math.max(140, dims.width));
    const targetH =
      dims.width > 0 ? Math.max(60, Math.round(targetW * (dims.height / dims.width))) : 160;
    onUpdateImageData(
      {
        label: imported.label,
        assetId: imported.assetId,
        src: undefined,
        fileName: imported.fileName,
        naturalWidth: dims.width,
        naturalHeight: dims.height,
      },
      { width: targetW, height: targetH }
    );
  };

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmed = urlInput.trim();
    if (!onUpdateImageData || !isImageUrlCandidate(trimmed)) return;
    onUpdateImageData({
      label: messages().mindmap.imageUrl,
      src: trimmed,
      assetId: undefined,
      fileName: undefined,
    });
    setUrlInput('');
    setShowUrlPrompt(false);
  };

  if (!resolvedUrl || loadError) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-1.5 p-2 rounded-xl border border-dashed text-center ${
          isDark
            ? 'bg-slate-900/60 border-slate-700 text-slate-300'
            : 'bg-slate-100/80 border-slate-300 text-slate-600'
        }`}
      >
        <ImageIcon className="w-5 h-5 opacity-70 shrink-0" />
        <span className="text-[11px] font-medium truncate max-w-[92%]">
          {loadError ? m.canvas.imageLoadFailed : m.canvas.noImage}
        </span>
        {!isReading && onUpdateImageData && (
          <>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid={`mindmap-image-upload-${node.id}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-indigo-600 text-white hover:bg-indigo-500 flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                {m.canvas.upload}
              </button>
              <button
                type="button"
                data-testid={`mindmap-image-url-btn-${node.id}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowUrlPrompt((v) => !v);
                }}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border flex items-center gap-1 cursor-pointer ${
                  isDark
                    ? 'border-slate-700 hover:bg-slate-800'
                    : 'border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Link2 className="w-3 h-3" />
                URL
              </button>
            </div>
            {/* #291: put an AI-generated picture into this Image */}
            {imageScope && (
              <button
                type="button"
                data-testid={`inner-image-generate-${node.id}`}
                title={m.aiImageInner.generateTitle}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  openGenerateImageDialog({ image: { scope: imageScope, nodeId: node.id } });
                }}
                className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-indigo-600 text-white hover:bg-indigo-500 flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                {m.aiImageInner.generate}
              </button>
            )}
            {showUrlPrompt && (
              <form
                data-mindmap-transient="true"
                onSubmit={handleApplyUrl}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1 w-full max-w-[190px]"
              >
                <input
                  type="url"
                  autoFocus
                  data-testid={`mindmap-image-url-input-${node.id}`}
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setShowUrlPrompt(false);
                    }
                  }}
                  placeholder="https://..."
                  className={`flex-1 min-w-0 px-1.5 py-0.5 rounded text-[10px] border outline-none ${
                    isDark
                      ? 'bg-slate-900 border-slate-700 text-slate-100'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <button
                  type="submit"
                  data-testid={`mindmap-image-url-submit-${node.id}`}
                  className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-500 text-slate-950 font-semibold cursor-pointer"
                >
                  {m.canvas.ok}
                </button>
              </form>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
                e.target.value = '';
              }}
            />
          </>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={node.data.alt || node.data.label || 'Image'}
      draggable={false}
      onError={() => setLoadError(true)}
      style={{ objectFit: node.data.objectFit || 'contain' }}
      className="w-full h-full rounded-lg pointer-events-none select-none"
    />
  );
};

/**
 * The picture of an Image inside a Diagram or MindMap. With `imageScope` it also shows what an AI job
 * does to it (progress, error, the pending new image offset over the original, Compare; #291) and offers
 * "generate with AI" while it is empty.
 */
export const MindMapInnerImageContent: React.FC<React.ComponentProps<typeof MindMapInnerImageBody>> = (props) => {
  const { node, imageScope, isDark } = props;
  if (!imageScope) return <MindMapInnerImageBody {...props} />;
  return (
    <div className="relative w-full h-full overflow-visible">
      <MindMapInnerImageBody {...props} />
      <PendingImageOverlay
        scope={imageScope}
        nodeId={node.id}
        pendingImage={node.data.pendingImage}
        width={node.width ?? 240}
        height={node.height ?? 180}
        isDark={isDark}
      />
    </div>
  );
};

export const MindMapInnerDiagramContent: React.FC<{
  node: NeuroNode;
  isDark: boolean;
  onFocusDiagram: () => void;
}> = ({ node, isDark, onFocusDiagram }) => {
  const m = useMessages();
  const mermaidCode =
    node.data.mermaidCode ||
    'flowchart TD\n  Start([Start]) --> Process[Action]\n  Process --> End([Done])';

  const compiled = useMemo(() => {
    try {
      return DiagramPipeline.compile({
        mermaidCode,
        savedSubNodes: node.data.customData?.subNodes as NeuroNode[] | undefined,
        savedSubEdges: node.data.customData?.subEdges as NeuroEdge[] | undefined,
        direction: node.data.diagramOrientation || 'TB',
        diagramKind: node.data.diagramKind || 'flowchart',
      });
    } catch {
      return null;
    }
  }, [
    mermaidCode,
    node.data.customData?.subNodes,
    node.data.customData?.subEdges,
    node.data.diagramOrientation,
    node.data.diagramKind,
  ]);

  const previewNodes = compiled?.nodes || [];
  const previewEdges = compiled?.edges || [];

  const viewBox = useMemo(() => {
    if (previewNodes.length === 0) return '0 0 260 140';
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of previewNodes) {
      const nw = n.width ?? 120;
      const nh = n.height ?? 44;
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + nw);
      maxY = Math.max(maxY, n.position.y + nh);
    }
    const pad = 16;
    return `${minX - pad} ${minY - pad} ${Math.max(80, maxX - minX + pad * 2)} ${Math.max(60, maxY - minY + pad * 2)}`;
  }, [previewNodes]);

  return (
    <div
      style={{
        backgroundColor:
          node.data.backgroundColor && node.data.backgroundColor !== 'transparent'
            ? node.data.backgroundColor
            : undefined,
        borderColor:
          node.data.borderColor && node.data.borderColor !== 'transparent'
            ? node.data.borderColor
            : undefined,
        borderWidth:
          node.data.borderColor && node.data.borderColor !== 'transparent'
            ? `${node.data.borderWidth ?? 1.5}px`
            : undefined,
      }}
      className={`w-full h-full rounded-xl flex flex-col overflow-hidden border ${
        isDark
          ? 'bg-slate-900/90 border-slate-700 text-slate-100'
          : 'bg-white/95 border-slate-300 text-slate-800'
      }`}
    >
      <div
        className={`h-7 px-2 flex items-center justify-between border-b shrink-0 ${
          isDark
            ? 'bg-slate-800/80 border-slate-700'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Workflow className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          <span className="text-[11px] font-semibold truncate">
            {node.data.title || node.data.label || 'Diagram'}
          </span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFocusDiagram();
          }}
          data-testid={`mindmap-nested-diagram-focus-${node.id}`}
          title={m.mindmap.editDiagram}
          className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-indigo-500/15 hover:bg-indigo-500/30 text-indigo-400 flex items-center gap-1 cursor-pointer"
        >
          <Maximize2 className="w-2.5 h-2.5" />
          <span>{m.mindmap.edit}</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 p-1.5 flex items-center justify-center">
        {previewNodes.length > 0 ? (
          <svg viewBox={viewBox} className="w-full h-full">
            {previewEdges.map((e) => {
              const s = previewNodes.find((n) => n.id === e.source);
              const t = previewNodes.find((n) => n.id === e.target);
              if (!s || !t) return null;
              const sx = s.position.x + (s.width ?? 120) / 2;
              const sy = s.position.y + (s.height ?? 44) / 2;
              const tx = t.position.x + (t.width ?? 120) / 2;
              const ty = t.position.y + (t.height ?? 44) / 2;
              return (
                <line
                  key={e.id}
                  x1={sx}
                  y1={sy}
                  x2={tx}
                  y2={ty}
                  stroke="#818cf8"
                  strokeWidth={2}
                />
              );
            })}
            {previewNodes.map((pn) => (
              <g key={pn.id}>
                <rect
                  x={pn.position.x}
                  y={pn.position.y}
                  width={pn.width ?? 120}
                  height={pn.height ?? 44}
                  rx={8}
                  fill={isDark ? '#1e293b' : '#f8fafc'}
                  stroke={isDark ? '#475569' : '#94a3b8'}
                  strokeWidth={1.5}
                />
                <text
                  x={pn.position.x + (pn.width ?? 120) / 2}
                  y={pn.position.y + (pn.height ?? 44) / 2 + 4}
                  textAnchor="middle"
                  fontSize="11"
                  fill={isDark ? '#f1f5f9' : '#0f172a'}
                >
                  {(pn.data?.label || pn.id).slice(0, 16)}
                </text>
              </g>
            ))}
          </svg>
        ) : (
          <span className="text-[11px] opacity-60">{messages().defaults.emptyDiagram}</span>
        )}
      </div>
    </div>
  );
};

export {
  buildMindMapEdgePath,
  computeNodePortPoint,
  type MindMapEdgePathGeometry,
};

/** Above every inner node (user z-indexes, selection lift) yet below menus / floating bars (999990). */
const CONNECTOR_HANDLES_Z_INDEX = 900000;

export interface MindMapEdgeSvgLayerProps {
  nodes: NeuroNode[];
  edges: NeuroEdge[];
  boundaries?: MindMapBoundary[];
  docForBounds?: MindMapDocument;
  selectedEdgeIds: Set<string>;
  isDark: boolean;
  isReading: boolean;
  connectorPreview?: {
    sourceId: string;
    sourceHandle?: string | null;
    targetId?: string | null;
    targetHandle?: string | null;
    targetPoint: Point;
    routingType: EdgeRoutingType;
  } | null;
  onSelectEdge: (edge: NeuroEdge, e: React.MouseEvent) => void;
  onDoubleClickEdge?: (edge: NeuroEdge, e: React.MouseEvent) => void;
  onUpdateEdge?: (edgeId: string, patch: { data?: Partial<NeuroEdgeData> }) => void;
  worldScale?: number;
  /** Optional hooks around each handle drag (Diagram uses them to merge the drag into one Undo entry). */
  onHandleGestureStart?: () => (() => void) | void;
  /**
   * `paths` (default): connector paths, labels and hit areas, below the nodes.
   * `handles`: ONLY the selected Connector's endpoint / control handles, rendered above every node so
   * an endpoint sitting on a node border is a full circle and always wins the hit-test (ADR-0006).
   */
  layer?: 'paths' | 'handles';
}

export const MindMapEdgeSvgLayer: React.FC<MindMapEdgeSvgLayerProps> = ({
  nodes,
  edges,
  boundaries = [],
  docForBounds,
  selectedEdgeIds,
  isDark,
  isReading,
  connectorPreview = null,
  onSelectEdge,
  onDoubleClickEdge,
  onUpdateEdge,
  worldScale = 1,
  onHandleGestureStart,
  layer = 'paths',
}) => {
  const startWorldDrag = (
    e: React.MouseEvent,
    onDrag: (dx: number, dy: number) => void
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const scale = worldScale > 0.05 ? worldScale : 1;
    const endGesture = onHandleGestureStart?.();
    const handleMove = (ev: MouseEvent) => {
      onDrag((ev.clientX - startX) / scale, (ev.clientY - startY) / scale);
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      if (typeof endGesture === 'function') endGesture();
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };
  const nodeMap = useMemo(() => {
    const map = new Map<string, NeuroNode>();
    for (const n of nodes) {
      if (!n.hidden) map.set(n.id, n);
    }
    if (docForBounds && boundaries.length > 0) {
      const effectiveDoc = { ...docForBounds, nodes };
      for (const b of boundaries) {
        const bBounds = computeMindMapBoundaryBounds(effectiveDoc, b);
        if (bBounds) {
          map.set(b.id, {
            id: b.id,
            type: 'frame',
            position: { x: bBounds.x, y: bBounds.y },
            width: bBounds.width,
            height: bBounds.height,
            data: { label: b.title || messages().defaults.boundary },
          });
        }
      }
    }
    return map;
  }, [nodes, boundaries, docForBounds]);

  const defaultConnectorStroke = isDark ? '#94a3b8' : '#475569';
  const defaultBranchStroke = isDark ? '#818cf8' : '#4f46e5';

  const markerColors = useMemo(() => {
    const set = new Set<string>(['#06b6d4', '#64748b', defaultConnectorStroke, defaultBranchStroke]);
    for (const edge of edges) {
      if (edge.data?.color) set.add(edge.data.color);
      if (typeof edge.style?.stroke === 'string') set.add(edge.style.stroke);
    }
    return Array.from(set);
  }, [edges, defaultConnectorStroke, defaultBranchStroke]);

  const markerIdForColor = (c: string) => `mm-arrow-${c.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <svg
      className="absolute top-0 left-0 overflow-visible pointer-events-none"
      style={{ width: 1, height: 1, zIndex: layer === 'handles' ? CONNECTOR_HANDLES_Z_INDEX : 1 }}
      data-testid={layer === 'handles' ? 'mindmap-edge-handles-svg' : 'mindmap-edges-svg'}
    >
      {layer === 'paths' && (
      <defs>
        {markerColors.map((c) => (
          <marker
            key={c}
            id={markerIdForColor(c)}
            markerWidth="10"
            markerHeight="10"
            refX="8"
            refY="5"
            orient="auto-start-reverse"
            markerUnits="strokeWidth"
          >
            <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={c} />
          </marker>
        ))}
      </defs>
      )}

      {edges.map((edge) => {
        const source = nodeMap.get(edge.source);
        const target = nodeMap.get(edge.target);
        if (!source || !target) return null;

        const kind = edge.data?.edgeKind || 'branch';
        const isConnector = kind === 'connector';
        const isSelected = selectedEdgeIds.has(edge.id);

        const defaultStroke = isConnector
          ? isDark
            ? '#94a3b8'
            : '#475569'
          : isDark
          ? '#818cf8'
          : '#4f46e5';

        const stroke = isSelected
          ? '#06b6d4'
          : edge.data?.color || (edge.style?.stroke as string) || defaultStroke;

        const routing: EdgeRoutingType =
          edge.data?.routingType || (isConnector ? 'smoothstep' : 'bezier');
        const branchLayout =
          source.data.mindMapLayout || docForBounds?.defaultLayout || 'left-to-right';

        const edgePathGeom = buildMindMapEdgePath(
          source,
          target,
          routing,
          {
            isBranch: !isConnector,
            branchLayout,
            sourceHandle: edge.sourceHandle,
            targetHandle: edge.targetHandle,
            strokeWidth: edge.data?.strokeWidth ?? (isConnector ? 2 : 2.2),
          },
          isConnector ? nodes : undefined,
          isConnector ? { ...edge.data, label: edge.label } : undefined
        );
        const { pathD, labelX, labelY } = edgePathGeom;
        const showConnectorHandles =
          isConnector && isSelected && selectedEdgeIds.size === 1 && !isReading && Boolean(onUpdateEdge);
        const effP1 = edgePathGeom.p1;
        const effP2 = edgePathGeom.p2;
        const effSourceSide = edgePathGeom.sourceSide ?? 'right';
        const effTargetSide = edgePathGeom.targetSide ?? 'left';
        const connectorObstacles = showConnectorHandles
          ? nodes
              .filter((n) => !n.hidden && n.type !== 'frame')
              .map((n) => ({
                x: n.position.x,
                y: n.position.y,
                width: n.width ?? n.measured?.width ?? 156,
                height: n.height ?? n.measured?.height ?? 48,
              }))
          : undefined;
        const controlHandles =
          showConnectorHandles && effP1 && effP2
            ? getConnectorControlHandles({
                p1: effP1,
                p2: effP2,
                sourceSide: effSourceSide,
                targetSide: effTargetSide,
                routingType: routing,
                geometry: edge.data?.geometry,
                obstacles: connectorObstacles,
              })
            : null;

        const dashArray =
          edge.data?.lineStyle === 'dashed'
            ? '6 4'
            : edge.data?.lineStyle === 'dotted'
            ? '2 3'
            : undefined;

        const hasArrowStart = isConnector && Boolean(edge.data?.arrowStart);
        const hasArrowEnd = isConnector && edge.data?.arrowEnd !== false;
        const markerUrl = `url(#${markerIdForColor(stroke)})`;

        if (layer === 'handles' && !(showConnectorHandles && effP1 && effP2 && onUpdateEdge)) return null;

        return (
          <g
            key={edge.id}
            data-testid={layer === 'handles' ? `mindmap-edge-handles-${edge.id}` : `mindmap-edge-${edge.id}`}
            data-edge-kind={kind}
          >
            {layer === 'paths' && (
            <>
            {/* Invisible wider hit path */}
            {!isReading && (
              <path
                d={pathD}
                fill="none"
                stroke="transparent"
                strokeWidth={14}
                style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  onSelectEdge(edge, e);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onDoubleClickEdge?.(edge, e);
                }}
              />
            )}
            <path
              d={pathD}
              fill="none"
              stroke={stroke}
              strokeWidth={edge.data?.strokeWidth ?? (isConnector ? 2 : 2.2)}
              strokeDasharray={dashArray}
              strokeLinecap="round"
              markerStart={hasArrowStart ? markerUrl : undefined}
              markerEnd={hasArrowEnd ? markerUrl : undefined}
            />
            {edge.label && (
              <g
                transform={`translate(${labelX}, ${labelY})`}
                style={{ pointerEvents: 'all', cursor: isConnector && !isReading ? 'grab' : 'pointer' }}
                onMouseDown={(e) => {
                  if (isConnector && !isReading && onUpdateEdge && edgePathGeom.polyline) {
                    const poly = edgePathGeom.polyline;
                    const basePt = { x: labelX, y: labelY };
                    let moved = false;
                    startWorldDrag(e, (dx, dy) => {
                      if (!moved && Math.hypot(dx, dy) < 3) return;
                      moved = true;
                      const proj = projectPointOntoPolyline(poly, {
                        x: basePt.x + dx,
                        y: basePt.y + dy,
                      });
                      onUpdateEdge(edge.id, { data: { labelT: proj.t } });
                    });
                  }
                }}
                onDoubleClick={(e) => {
                  if (!isReading) {
                    e.stopPropagation();
                    onDoubleClickEdge?.(edge, e);
                  }
                }}
              >
                <rect
                  x={-Math.max(24, edge.label.length * 3.8 + 8)}
                  y={-10}
                  width={Math.max(48, edge.label.length * 7.6 + 16)}
                  height={20}
                  rx={6}
                  fill={
                    (edge.data?.labelPlacement || 'on-line') === 'on-line'
                      ? isDark
                        ? '#0f172a'
                        : '#ffffff'
                      : 'transparent'
                  }
                  stroke={
                    (edge.data?.labelPlacement || 'on-line') === 'on-line'
                      ? isSelected
                        ? '#06b6d4'
                        : stroke
                      : 'none'
                  }
                  strokeWidth={1}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="11"
                  fill={isDark ? '#f1f5f9' : '#0f172a'}
                >
                  {edge.label}
                </text>
              </g>
            )}
            </>
            )}
            {layer === 'handles' && showConnectorHandles && effP1 && effP2 && onUpdateEdge && (
              <g className="mindmap-connector-control-handles">
                {controlHandles?.kind === 'bezier' && (
                  <>
                    <line
                      x1={effP1.x}
                      y1={effP1.y}
                      x2={controlHandles.c1.x}
                      y2={controlHandles.c1.y}
                      stroke="#06b6d4"
                      strokeWidth={1.2}
                      strokeDasharray="3 3"
                      strokeOpacity={0.7}
                      style={{ pointerEvents: 'none' }}
                    />
                    <line
                      x1={effP2.x}
                      y1={effP2.y}
                      x2={controlHandles.c2.x}
                      y2={controlHandles.c2.y}
                      stroke="#06b6d4"
                      strokeWidth={1.2}
                      strokeDasharray="3 3"
                      strokeOpacity={0.7}
                      style={{ pointerEvents: 'none' }}
                    />
                    <circle
                      data-testid={`mindmap-edge-bezier-c1-${edge.id}`}
                      cx={controlHandles.c1.x}
                      cy={controlHandles.c1.y}
                      r={6}
                      fill="#06b6d4"
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                      strokeWidth={1.5}
                      style={{ pointerEvents: 'all', cursor: 'grab' }}
                      onMouseDown={(e) => {
                        const base = { ...controlHandles.c1 };
                        startWorldDrag(e, (dx, dy) => {
                          onUpdateEdge(edge.id, {
                            data: {
                              geometry: {
                                ...edge.data?.geometry,
                                controlPoint1: {
                                  x: Math.round(base.x + dx),
                                  y: Math.round(base.y + dy),
                                },
                              },
                            },
                          });
                        });
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onUpdateEdge(edge.id, {
                          data: {
                            geometry: {
                              ...edge.data?.geometry,
                              controlPoint1: undefined,
                            },
                          },
                        });
                      }}
                    />
                    <circle
                      data-testid={`mindmap-edge-bezier-c2-${edge.id}`}
                      cx={controlHandles.c2.x}
                      cy={controlHandles.c2.y}
                      r={6}
                      fill="#06b6d4"
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                      strokeWidth={1.5}
                      style={{ pointerEvents: 'all', cursor: 'grab' }}
                      onMouseDown={(e) => {
                        const base = { ...controlHandles.c2 };
                        startWorldDrag(e, (dx, dy) => {
                          onUpdateEdge(edge.id, {
                            data: {
                              geometry: {
                                ...edge.data?.geometry,
                                controlPoint2: {
                                  x: Math.round(base.x + dx),
                                  y: Math.round(base.y + dy),
                                },
                              },
                            },
                          });
                        });
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onUpdateEdge(edge.id, {
                          data: {
                            geometry: {
                              ...edge.data?.geometry,
                              controlPoint2: undefined,
                            },
                          },
                        });
                      }}
                    />
                  </>
                )}

                {controlHandles?.kind === 'smoothstep' &&
                  controlHandles.segments.map((seg) => (
                    <rect
                      key={`mm-step-${seg.index}`}
                      data-testid={`mindmap-edge-step-handle-${edge.id}-${seg.index}`}
                      x={seg.point.x - (seg.axis === 'y' ? 9 : 4)}
                      y={seg.point.y - (seg.axis === 'y' ? 4 : 9)}
                      width={seg.axis === 'y' ? 18 : 8}
                      height={seg.axis === 'y' ? 8 : 18}
                      rx={4}
                      fill="#06b6d4"
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                      strokeWidth={1.5}
                      style={{
                        pointerEvents: 'all',
                        cursor: seg.axis === 'y' ? 'ns-resize' : 'ew-resize',
                      }}
                      onMouseDown={(e) => {
                        const basePolyline = controlHandles.polyline.map((pt) => ({ ...pt }));
                        const initialCoord = seg.axis === 'y' ? seg.point.y : seg.point.x;
                        const segIndex = seg.index;
                        const axis = seg.axis;
                        startWorldDrag(e, (dx, dy) => {
                          const delta = axis === 'y' ? dy : dx;
                          const nextStepPoints = updateSmoothstepSegment(
                            basePolyline,
                            segIndex,
                            Math.round(initialCoord + delta),
                            effSourceSide,
                            effTargetSide
                          );
                          onUpdateEdge(edge.id, {
                            data: {
                              geometry: {
                                ...edge.data?.geometry,
                                stepPoints: nextStepPoints,
                                stepOffset: undefined,
                              },
                            },
                          });
                        });
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onUpdateEdge(edge.id, {
                          data: {
                            geometry: {
                              ...edge.data?.geometry,
                              stepPoints: undefined,
                              stepOffset: undefined,
                            },
                          },
                        });
                      }}
                    />
                  ))}

                {controlHandles?.kind === 'straight' && (
                  <>
                    {controlHandles.segmentMidpoints.map((mid) => (
                      <circle
                        key={`mm-add-${mid.insertIndex}`}
                        data-testid={`mindmap-edge-waypoint-add-${edge.id}-${mid.insertIndex}`}
                        cx={mid.point.x}
                        cy={mid.point.y}
                        r={5}
                        fill={isDark ? '#0f172a' : '#ffffff'}
                        stroke="#06b6d4"
                        strokeWidth={1.5}
                        style={{ pointerEvents: 'all', cursor: 'crosshair' }}
                        onMouseDown={(e) => {
                          const baseWaypoints = [...(edge.data?.geometry?.waypoints ?? [])];
                          const insertIdx = mid.insertIndex;
                          const base = { ...mid.point };
                          startWorldDrag(e, (dx, dy) => {
                            const next = [...baseWaypoints];
                            next.splice(insertIdx, 0, {
                              x: Math.round(base.x + dx),
                              y: Math.round(base.y + dy),
                            });
                            onUpdateEdge(edge.id, {
                              data: {
                                geometry: {
                                  ...edge.data?.geometry,
                                  waypoints: next,
                                },
                              },
                            });
                          });
                        }}
                      />
                    ))}
                    {controlHandles.waypoints.map((wp) => (
                      <circle
                        key={`mm-wp-${wp.index}`}
                        data-testid={`mindmap-edge-waypoint-${edge.id}-${wp.index}`}
                        cx={wp.point.x}
                        cy={wp.point.y}
                        r={6}
                        fill="#06b6d4"
                        stroke={isDark ? '#0f172a' : '#ffffff'}
                        strokeWidth={1.5}
                        style={{ pointerEvents: 'all', cursor: 'grab' }}
                        onMouseDown={(e) => {
                          const idx = wp.index;
                          const baseWaypoints = [...(edge.data?.geometry?.waypoints ?? [])];
                          const base = { ...wp.point };
                          startWorldDrag(e, (dx, dy) => {
                            const next = [...baseWaypoints];
                            next[idx] = {
                              x: Math.round(base.x + dx),
                              y: Math.round(base.y + dy),
                            };
                            onUpdateEdge(edge.id, {
                              data: {
                                geometry: {
                                  ...edge.data?.geometry,
                                  waypoints: next,
                                },
                              },
                            });
                          });
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const next = [...(edge.data?.geometry?.waypoints ?? [])];
                          next.splice(wp.index, 1);
                          onUpdateEdge(edge.id, {
                            data: {
                              geometry: {
                                ...edge.data?.geometry,
                                waypoints: next.length > 0 ? next : undefined,
                              },
                            },
                          });
                        }}
                      />
                    ))}
                  </>
                )}

                {/* Source & Target Perimeter Anchor Handles */}
                <circle
                  data-testid={`mindmap-edge-endpoint-source-${edge.id}`}
                  cx={effP1.x}
                  cy={effP1.y}
                  r={6}
                  fill={isDark ? '#0f172a' : '#ffffff'}
                  stroke="#06b6d4"
                  strokeWidth={2}
                  style={{ pointerEvents: 'all', cursor: 'grab' }}
                  onMouseDown={(e) => {
                    const srcRect = {
                      x: source.position.x,
                      y: source.position.y,
                      width: source.width ?? source.measured?.width ?? 156,
                      height: source.height ?? source.measured?.height ?? 48,
                    };
                    const base = { ...effP1 };
                    startWorldDrag(e, (dx, dy) => {
                      const proj = projectPointToNodePerimeter(
                        { x: base.x + dx, y: base.y + dy },
                        srcRect,
                        0.04
                      );
                      onUpdateEdge(edge.id, {
                        data: {
                          sourceAnchor: { side: proj.side, offset: proj.offset },
                          geometry: edge.data?.geometry
                            ? { ...edge.data.geometry, stepPoints: undefined, stepOffset: undefined }
                            : undefined,
                        },
                      });
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onUpdateEdge(edge.id, {
                      data: {
                        sourceAnchor: undefined,
                        geometry: edge.data?.geometry
                          ? { ...edge.data.geometry, stepPoints: undefined, stepOffset: undefined }
                          : undefined,
                      },
                    });
                  }}
                />
                <circle
                  data-testid={`mindmap-edge-endpoint-target-${edge.id}`}
                  cx={effP2.x}
                  cy={effP2.y}
                  r={6}
                  fill={isDark ? '#0f172a' : '#ffffff'}
                  stroke="#06b6d4"
                  strokeWidth={2}
                  style={{ pointerEvents: 'all', cursor: 'grab' }}
                  onMouseDown={(e) => {
                    const tgtRect = {
                      x: target.position.x,
                      y: target.position.y,
                      width: target.width ?? target.measured?.width ?? 156,
                      height: target.height ?? target.measured?.height ?? 48,
                    };
                    const base = { ...effP2 };
                    startWorldDrag(e, (dx, dy) => {
                      const proj = projectPointToNodePerimeter(
                        { x: base.x + dx, y: base.y + dy },
                        tgtRect,
                        0.04
                      );
                      onUpdateEdge(edge.id, {
                        data: {
                          targetAnchor: { side: proj.side, offset: proj.offset },
                          geometry: edge.data?.geometry
                            ? { ...edge.data.geometry, stepPoints: undefined, stepOffset: undefined }
                            : undefined,
                        },
                      });
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onUpdateEdge(edge.id, {
                      data: {
                        targetAnchor: undefined,
                        geometry: edge.data?.geometry
                          ? { ...edge.data.geometry, stepPoints: undefined, stepOffset: undefined }
                          : undefined,
                      },
                    });
                  }}
                />
              </g>
            )}
          </g>
        );
      })}

      {layer === 'paths' && connectorPreview && (() => {
        const src = nodeMap.get(connectorPreview.sourceId);
        if (!src) return null;
        const snappedTarget = connectorPreview.targetId
          ? nodeMap.get(connectorPreview.targetId)
          : undefined;
        const cursorTarget: NeuroNode = {
          id: '__connector_cursor__',
          type: 'shape',
          position: {
            x: connectorPreview.targetPoint.x - 1,
            y: connectorPreview.targetPoint.y - 1,
          },
          width: 2,
          height: 2,
          data: { label: '' },
        };
        const previewGeom = buildMindMapEdgePath(
          src,
          snappedTarget ?? cursorTarget,
          connectorPreview.routingType,
          {
            isBranch: false,
            sourceHandle: connectorPreview.sourceHandle,
            targetHandle: snappedTarget ? connectorPreview.targetHandle : null,
            strokeWidth: 2,
          },
          nodes
        );
        return (
          <path
            data-testid="mindmap-connector-live-preview"
            data-routing-type={connectorPreview.routingType}
            data-target-id={snappedTarget?.id ?? ''}
            data-target-handle={snappedTarget ? (connectorPreview.targetHandle ?? '') : ''}
            d={previewGeom.pathD}
            fill="none"
            stroke="#06b6d4"
            strokeWidth={2}
            strokeDasharray="6 4"
            strokeLinecap="round"
            markerEnd={`url(#${markerIdForColor('#06b6d4')})`}
          />
        );
      })()}
    </svg>
  );
};

export interface InnerNodeResizeHandleWrapperProps {
  isSelected: boolean;
  onResizeMouseDown: (e: React.MouseEvent, dir: ResizeDirection) => void;
  disabled?: boolean;
}

export const InnerNodeResizeHandles: React.FC<InnerNodeResizeHandleWrapperProps> = ({
  isSelected,
  onResizeMouseDown,
  disabled = false,
}) => (
  <ResizeHandles
    isSelected={isSelected}
    testIdPrefix="mindmap-inner"
    onResizeMouseDown={onResizeMouseDown}
    disabled={disabled}
    hoverGroupClassName="group-hover/mmnode:opacity-100"
  />
);

export const MindMapThemeMenu: React.FC<{
  doc: MindMapDocument;
  isDark: boolean;
  onSelectTheme: (theme: MindMapThemeConfig) => void;
  onClose?: () => void;
}> = ({ doc, isDark, onSelectTheme, onClose }) => {
  const m = useMessages();
  const updateLevelColor = (
    levelKey: 'level1' | 'level2' | 'level3Plus',
    field: keyof MindMapThemeLevelStyle,
    value: string
  ) => {
    onSelectTheme({
      ...doc.theme,
      [levelKey]: {
        ...doc.theme[levelKey],
        [field]: value,
      },
    });
  };

  return (
    <div
      data-testid="mindmap-theme-popover"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`w-64 p-3 rounded-xl border shadow-2xl text-xs flex flex-col gap-2.5 ${
        isDark
          ? 'bg-slate-900 border-slate-700 text-slate-100'
          : 'bg-white border-slate-200 text-slate-800'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[11px] uppercase tracking-wider opacity-70">
          {m.mindmap.theme}
        </span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] opacity-60 hover:opacity-100 cursor-pointer"
          >
            {m.mindmap.done}
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {MINDMAP_THEME_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`mindmap-theme-preset-${preset.id}`}
            onClick={() => onSelectTheme(preset.theme)}
            className={`px-2 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800'
                : 'border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: preset.theme.level1.backgroundColor }}
            />
            <span>{mindMapThemeName(m, preset.id, preset.name)}</span>
          </button>
        ))}
      </div>

      <div className="border-t border-slate-500/20 pt-2 flex flex-col gap-1.5">
        {(
          [
            { key: 'level1', label: m.mindmap.level1 },
            { key: 'level2', label: m.mindmap.level2 },
            { key: 'level3Plus', label: m.mindmap.level3 },
          ] as const
        ).map((row) => {
          const st = doc.theme[row.key];
          return (
            <div key={row.key} className="flex items-center justify-between gap-2">
              <span className="text-[11px] opacity-80 truncate">{row.label}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                <label className="flex items-center gap-0.5 text-[10px]" title={m.mindmap.background}>
                  {m.mindmap.bg}
                  <input
                    type="color"
                    value={st.backgroundColor}
                    data-testid={`mindmap-theme-${row.key}-bg`}
                    onChange={(e) =>
                      updateLevelColor(row.key, 'backgroundColor', e.target.value)
                    }
                    className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-0.5 text-[10px]" title={m.mindmap.outline}>
                  {m.mindmap.line}
                  <input
                    type="color"
                    value={st.borderColor}
                    data-testid={`mindmap-theme-${row.key}-border`}
                    onChange={(e) =>
                      updateLevelColor(row.key, 'borderColor', e.target.value)
                    }
                    className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer"
                  />
                </label>
                <label className="flex items-center gap-0.5 text-[10px]" title={m.mindmap.textColor}>
                  {m.mindmap.txt}
                  <input
                    type="color"
                    value={st.color}
                    data-testid={`mindmap-theme-${row.key}-color`}
                    onChange={(e) =>
                      updateLevelColor(row.key, 'color', e.target.value)
                    }
                    className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export { Trash2, ArrowRight, Spline };

/**
 * Creative-Neuro Diagram Container & Independent Viewport Canvas
 * Path: src/components/diagram/DiagramViewportCanvas.tsx
 *
 * Renders a Diagram's isolated DiagramDocument in Editing (on the Page) and Focus. All
 * interaction behavior follows the Page (reference) through the shared interaction layer:
 *   - keyboard: `engine/interaction` resolver + `workspace/diagramInteractionScope` executor
 *   - object creation / defaults: `engine/interaction/interactionCreate` + `nodeDefaults`
 *   - handles: shared `ResizeHandles`, 4-edge `+` ConnectorHandles, Line endpoint handles
 *   - Floating Action Bar: the Page's `NodeFloatingActionBar` / `EdgeFloatingActionBar`
 *     bound to this Diagram's document, shown above the selected inner object
 *   - marquee, Connector adjustment and attached labels
 * A MindMap hosted here keeps using the MindMap interaction layer (`MindMapContainerBox`).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Edit3, Lock, Maximize2, Scan, Workflow } from 'lucide-react';
import { getStroke } from 'perfect-freehand';
import type {
  DiagramDocument,
  DiagramViewport,
  NeuroEdge,
  NeuroNode,
  NeuroNodeData,
  Point,
} from '../../types/index.ts';
import {
  CLICK_TO_CREATE_TOOLS,
  buildLastCreatedTypePayload,
  computeConnectPreview,
  computeSelectionBounds,
  nearestSide,
  buildMindMapEdgePath,
  buildToolCreationPayload,
  computeDiagramWheelViewport,
  isConnectorEndpointNode,
  computeDragSnap,
  computeLineEndpointDrag,
  createDefaultDiagramDocument,
  excludeMovedDescendants,
  normalizeMarqueeRect,
  planDirectionalSpawn,
  resolveDiagramByPath,
  selectInMarquee,
  snapLineRotationAngle,
  withAbsolutePositions,
  type AlignmentGuide,
  type MarqueeRect,
  type PlacementDirection,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { beginHistoryGesture } from '../../store/historyGesture.ts';
import { useIsConnectorEndpointNode } from '../canvas/nodes/ConnectorHandles.tsx';
import { sharedWheelGestureOwner } from '../../utils/canvasWheelViewport.ts';
import { reportWheelConsumer } from '../../utils/wheelDebug.ts';
import { NodeFloatingActionBar } from '../canvas/NodeFloatingActionBar.tsx';
import { ImageCaption } from '../canvas/nodes/ImageCaption.tsx';
import { ScopedEdgeFloatingActionBar, type EdgeBarScope } from '../canvas/edges/EdgeFloatingActionBar.tsx';
import { useDraggableFloatingBar } from '../canvas/hooks/useDraggableFloatingBar.ts';
import { getSvgPathFromStroke } from '../canvas/freehand/FreehandOverlay.tsx';
import { MindMapContainerBox } from '../mindmap/MindMapViewportCanvas.tsx';
import {
  MindMapEdgeSvgLayer,
  MindMapInnerImageContent,
} from '../mindmap/MindMapInnerItems.tsx';
import { DiagramMermaidPanel } from './DiagramMermaidPanel.tsx';
import { resolveMermaidPanelWidth } from './mermaidPanelWidth.ts';
import {
  computeResizedBounds,
  ResizeHandles,
  type ResizeDirection,
} from '../canvas/nodes/ResizeHandles.tsx';
import { resolveNodeStyle, verticalAlignToFlex } from '../canvas/nodes/nodeStyleUtils.ts';
import { DiagramAutoLayoutControls } from './DiagramAutoLayoutControls.tsx';
import { DiagramMermaidControls } from './DiagramMermaidControls.tsx';
import { buildDiagramEdgeBarScope, buildDiagramNodeBarScope } from './diagramBarScopes.ts';
import {
  ConnectPreviewPath,
  InnerConnectorHandles,
  InnerFrameBody,
  InnerLineBody,
  InnerShapeBody,
  InnerTextBody,
} from './diagramInnerViews.tsx';

const HEADER_HEIGHT = 34;

const TEXT_EDITABLE_TYPES = new Set(['shape', 'text', 'frame']);

const OPPOSITE_HANDLE: Record<PlacementDirection, PlacementDirection> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
};

const pathKey = (p: string[]) => p.join('::');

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

type Bounds = { x: number; y: number; width: number; height: number; rotation?: number };

interface DiagramViewportCanvasProps {
  /** Full path of this Diagram: `[topLevelDiagramId, ...nestedDiagramIds]`. */
  diagramPath: string[];
  doc: DiagramDocument;
  frameWidth: number;
  frameHeight: number;
  isDark: boolean;
  /**
   * True while the same Diagram is open in Focus Mode: the Page-side mirror stays rendered under
   * the Focus overlay but must not open label editors or Floating Action Bars of its own.
   */
  suspended?: boolean;
}

export const DiagramViewportCanvas: React.FC<DiagramViewportCanvasProps> = ({
  diagramPath,
  doc,
  frameWidth,
  frameHeight,
  isDark,
  suspended = false,
}) => {
  const diagramId = diagramPath[diagramPath.length - 1];
  const myPathKey = pathKey(diagramPath);
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const setDiagramViewport = useProjectStore((s) => s.setDiagramViewport);
  const toolMode = useProjectStore((s) => s.toolMode);
  const setToolMode = useProjectStore((s) => s.setToolMode);
  const projectId = useProjectStore((s) => s.project.id);
  const storeActiveDiagramSelection = useProjectStore((s) => s.activeDiagramSelection);
  const activeDiagramSelection =
    typeof window === 'undefined'
      ? useProjectStore.getState().activeDiagramSelection
      : storeActiveDiagramSelection;
  const storePureMermaidPendingWarning = useProjectStore((s) => s.pureMermaidPendingWarning);
  const pureMermaidPendingWarning =
    typeof window === 'undefined'
      ? useProjectStore.getState().pureMermaidPendingWarning
      : storePureMermaidPendingWarning;
  const pendingOutOfScopeSet = useMemo(() => {
    if (!pureMermaidPendingWarning || pureMermaidPendingWarning.diagramId !== diagramId) {
      return new Set<string>();
    }
    return new Set(pureMermaidPendingWarning.outOfScopeNodeIds);
  }, [pureMermaidPendingWarning, diagramId]);
  const setActiveDiagramSelection = useProjectStore((s) => s.setActiveDiagramSelection);
  const addDiagramInnerNode = useProjectStore((s) => s.addDiagramInnerNode);
  const updateDiagramInnerNode = useProjectStore((s) => s.updateDiagramInnerNode);
  const moveDiagramInnerNodes = useProjectStore((s) => s.moveDiagramInnerNodes);
  const storeHoveredGroupId = useProjectStore((s) => s.hoveredGroupId);
  const hoveredGroupId =
    typeof window === 'undefined' ? useProjectStore.getState().hoveredGroupId : storeHoveredGroupId;
  const setHoveredGroupId = useProjectStore((s) => s.setHoveredGroupId);
  const resizeDiagramFrame = useProjectStore((s) => s.resizeDiagramFrame);
  const toggleDiagramFrameFold = useProjectStore((s) => s.toggleDiagramFrameFold);
  const addDiagramInnerEdge = useProjectStore((s) => s.addDiagramInnerEdge);
  const updateDiagramInnerEdge = useProjectStore((s) => s.updateDiagramInnerEdge);
  const defaultEdgeRoutingType = useProjectStore((s) => s.defaultEdgeRoutingType || 'smoothstep');

  const [localPanViewport, setLocalPanViewport] = useState<DiagramViewport | null>(null);
  const [connectorSourceId, setConnectorSourceId] = useState<string | null>(null);
  const [dragOverrides, setDragOverrides] = useState<Record<string, Point> | null>(null);
  const [boundsOverrides, setBoundsOverrides] = useState<Record<string, Bounds> | null>(null);
  const [innerGuides, setInnerGuides] = useState<AlignmentGuide[]>([]);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const [connectDrag, setConnectDrag] = useState<{
    sourceId: string;
    direction: PlacementDirection;
    cursor: Point;
    targetId: string | null;
  } | null>(null);
  const [drawPoints, setDrawPoints] = useState<Array<[number, number, number]>>([]);
  const [editingDraft, setEditingDraft] = useState('');
  const [edgeDraft, setEdgeDraft] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);
  const edgeInputRef = useRef<HTMLInputElement>(null);
  const lastDraftSeedRef = useRef<string | null>(null);

  const panStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    latestVp: DiagramViewport;
  } | null>(null);

  const vp = localPanViewport ?? doc.viewport ?? { x: 0, y: 0, zoom: 1 };
  const isEditingMode = doc.mode !== 'reading';

  const selectionBelongsHere = Boolean(
    activeDiagramSelection && pathKey(activeDiagramSelection.diagramPath) === myPathKey
  );
  const selectedNodeIds = useMemo(
    () => (selectionBelongsHere ? activeDiagramSelection?.nodeIds || [] : []),
    [selectionBelongsHere, activeDiagramSelection]
  );
  const selectedEdgeIds = useMemo(
    () => (selectionBelongsHere ? activeDiagramSelection?.edgeIds || [] : []),
    [selectionBelongsHere, activeDiagramSelection]
  );
  const selectedNodeIdSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);
  const selectedEdgeIdSet = useMemo(() => new Set(selectedEdgeIds), [selectedEdgeIds]);

  const editingInnerId =
    isEditingMode && !suspended && selectionBelongsHere
      ? activeDiagramSelection?.editingItemId ?? null
      : null;
  const editingEdgeId =
    isEditingMode && !suspended && selectionBelongsHere
      ? activeDiagramSelection?.editingEdgeId ?? null
      : null;
  const editingGroupId =
    isEditingMode && !suspended && selectionBelongsHere
      ? activeDiagramSelection?.editingGroupId ?? null
      : null;
  const editingInitialValue = selectionBelongsHere
    ? activeDiagramSelection?.editingInitialValue
    : undefined;

  // ---------------------------------------------------------------------------------------------
  // Inline label edit lifecycle (shared semantics with the Page: Space appends, '' clears,
  // a printable character replaces, null keeps the text)
  // ---------------------------------------------------------------------------------------------
  useEffect(() => {
    if (!editingInnerId) {
      lastDraftSeedRef.current = null;
      return;
    }
    const seedKey = `${editingInnerId}::${String(editingInitialValue)}`;
    if (lastDraftSeedRef.current === seedKey) return;
    lastDraftSeedRef.current = seedKey;
    const target = doc.nodes.find((n) => n.id === editingInnerId);
    const current = target?.data?.label ?? '';
    const raw = current.trim().toLowerCase();
    const isPlaceholder =
      !raw ||
      raw === 'new node' ||
      raw === 'new idea' ||
      raw === 'empty node' ||
      raw === 'child node' ||
      raw === 'sibling node' ||
      raw === 'text note' ||
      raw === 'type text here...';
    if (editingInitialValue === ' ') {
      setEditingDraft(isPlaceholder ? ' ' : current + ' ');
    } else if (editingInitialValue === '') {
      setEditingDraft('');
    } else if (editingInitialValue !== null && editingInitialValue !== undefined) {
      setEditingDraft(editingInitialValue);
    } else {
      setEditingDraft(current);
    }
  }, [editingInnerId, editingInitialValue, doc.nodes]);

  useEffect(() => {
    if (editingInnerId && editInputRef.current) {
      editInputRef.current.focus({ preventScroll: true });
      if (editingInitialValue !== null && editingInitialValue !== undefined) {
        const len = editInputRef.current.value.length;
        editInputRef.current.setSelectionRange(len, len);
      } else {
        editInputRef.current.select();
      }
    }
  }, [editingInnerId, editingInitialValue]);

  useEffect(() => {
    if (!editingEdgeId) return;
    const edge = doc.edges.find((e) => e.id === editingEdgeId);
    setEdgeDraft(edge?.label ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingEdgeId]);

  useEffect(() => {
    if (editingEdgeId && edgeInputRef.current) {
      edgeInputRef.current.focus({ preventScroll: true });
      edgeInputRef.current.select();
    }
  }, [editingEdgeId]);

  // ---------------------------------------------------------------------------------------------
  // Wheel pan / zoom (independent viewport)
  // ---------------------------------------------------------------------------------------------
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      const owner = sharedWheelGestureOwner.resolve(e, el, e.clientX, e.clientY);
      if (owner !== el) return;

      const resolved = resolveDiagramByPath(useProjectStore.getState().nodes, diagramPath);
      const currentVp = resolved?.doc.viewport ?? doc.viewport ?? { x: 0, y: 0, zoom: 1 };

      const rect = el.getBoundingClientRect();
      const nextVp = computeDiagramWheelViewport(currentVp, {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        pointerX: e.clientX - rect.left,
        pointerY: e.clientY - rect.top,
        allowSideWheelZoom: true,
      });

      if (
        nextVp.x !== currentVp.x ||
        nextVp.y !== currentVp.y ||
        nextVp.zoom !== currentVp.zoom
      ) {
        reportWheelConsumer(e, 'canvas');
        e.preventDefault();
        e.stopPropagation();
        setDiagramViewport(diagramPath, nextVp);
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myPathKey, doc.viewport, setDiagramViewport]);

  // ---------------------------------------------------------------------------------------------
  // Coordinates: the world layer's measured scale includes Page zoom and any nested scaling
  // ---------------------------------------------------------------------------------------------
  const getWorldScale = (): number => {
    const el = worldRef.current;
    if (el && el.offsetWidth > 0) {
      const w = el.getBoundingClientRect().width;
      if (w > 0) return w / el.offsetWidth;
    }
    return vp.zoom || 1;
  };

  const toWorldPoint = (clientX: number, clientY: number): Point => {
    const el = worldRef.current;
    if (!el) return { x: 40, y: 40 };
    const rect = el.getBoundingClientRect();
    const scale = getWorldScale() || 1;
    return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
  };

  const select = (nodeIds: string[], edgeIds: string[] = []) => {
    setActiveDiagramSelection({
      diagramPath,
      nodeIds,
      edgeIds,
      editingItemId: null,
      editingInitialValue: null,
      editingEdgeId: null,
    });
  };

  const commitInnerEdit = () => {
    if (!editingInnerId) return;
    if (isEditingMode) {
      updateDiagramInnerNode(diagramPath, editingInnerId, { data: { label: editingDraft } });
    }
    if (selectionBelongsHere && activeDiagramSelection) {
      setActiveDiagramSelection({
        ...activeDiagramSelection,
        editingItemId: null,
        editingInitialValue: null,
      });
    }
  };

  const cancelInnerEdit = () => {
    if (selectionBelongsHere && activeDiagramSelection) {
      setActiveDiagramSelection({
        ...activeDiagramSelection,
        editingItemId: null,
        editingInitialValue: null,
      });
    }
  };

  const commitEdgeLabel = () => {
    if (!editingEdgeId) return;
    updateDiagramInnerEdge(diagramPath, editingEdgeId, { label: edgeDraft });
    if (selectionBelongsHere && activeDiagramSelection) {
      setActiveDiagramSelection({ ...activeDiagramSelection, editingEdgeId: null });
    }
  };

  const beginEdit = (nodeId: string) => {
    setActiveDiagramSelection({
      diagramPath,
      nodeIds: [nodeId],
      edgeIds: [],
      editingItemId: nodeId,
      editingInitialValue: null,
    });
  };

  // ---------------------------------------------------------------------------------------------
  // Viewport mouse down: pan, create by tool, draw, marquee selection
  // ---------------------------------------------------------------------------------------------
  const handleViewportMouseDown = (e: React.MouseEvent) => {
    const isMiddleOrRight = e.button === 1 || e.button === 2;
    const isLeftReadingPan = e.button === 0 && doc.mode === 'reading';

    if (isMiddleOrRight || isLeftReadingPan) {
      e.stopPropagation();
      const startVp = { ...vp };
      panStateRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        origX: startVp.x,
        origY: startVp.y,
        latestVp: startVp,
      };
      const panScale = getWorldScale() / (vp.zoom || 1) || 1;

      const onMouseMove = (moveEvent: MouseEvent) => {
        const state = panStateRef.current;
        if (!state || !state.active) return;
        const dx = (moveEvent.clientX - state.startX) / panScale;
        const dy = (moveEvent.clientY - state.startY) / panScale;
        const nextVp: DiagramViewport = {
          ...state.latestVp,
          x: state.origX + dx,
          y: state.origY + dy,
        };
        state.latestVp = nextVp;
        setLocalPanViewport(nextVp);
      };

      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        const state = panStateRef.current;
        panStateRef.current = null;
        setLocalPanViewport(null);
        if (state && (state.latestVp.x !== startVp.x || state.latestVp.y !== startVp.y)) {
          setDiagramViewport(diagramPath, state.latestVp);
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
      return;
    }

    if (e.button !== 0 || !isEditingMode) return;
    e.stopPropagation();

    // Commit any open label editor first (blur does it, but keep selection consistent)
    if (CLICK_TO_CREATE_TOOLS.has(toolMode)) {
      const worldPos = toWorldPoint(e.clientX, e.clientY);
      const st = useProjectStore.getState();
      const payload = buildToolCreationPayload(
        toolMode,
        { x: Math.round(worldPos.x), y: Math.round(worldPos.y) },
        { isDark, shapeType: st.lastCreatedShapeType || 'rounded' }
      );
      if (payload) {
        addDiagramInnerNode(diagramPath, payload);
        setToolMode('select');
      }
      return;
    }

    if (toolMode === 'draw') {
      const origin = toWorldPoint(e.clientX, e.clientY);
      let points: Array<[number, number, number]> = [[origin.x, origin.y, 0.5]];
      setDrawPoints(points);
      const onMove = (ev: MouseEvent) => {
        const p = toWorldPoint(ev.clientX, ev.clientY);
        points = [...points, [p.x, p.y, 0.5]];
        setDrawPoints(points);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setDrawPoints([]);
        if (points.length > 1) {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const [x, y] of points) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
          addDiagramInnerNode(diagramPath, {
            type: 'freehand',
            position: { x: minX, y: minY },
            width: Math.max(20, maxX - minX),
            height: Math.max(20, maxY - minY),
            locked: false,
            data: {
              label: 'Freehand Stroke',
              locked: false,
              points,
              color: '#6366f1',
              strokeColor: '#6366f1',
              strokeWidth: 6,
            },
          });
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
      return;
    }

    // select / connect tool on the empty canvas: marquee (left-drag) or clear selection
    setConnectorSourceId(null);
    const isAdditive = e.shiftKey || e.metaKey || e.ctrlKey;
    const startClient = { x: e.clientX, y: e.clientY };
    const startWorld = toWorldPoint(e.clientX, e.clientY);
    const baseNodeIds = isAdditive ? selectedNodeIds : [];
    const baseEdgeIds = isAdditive ? selectedEdgeIds : [];
    let dragged = false;
    let latestRect: MarqueeRect | null = null;

    const onMove = (ev: MouseEvent) => {
      if (!dragged && Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y) < 4) {
        return;
      }
      dragged = true;
      latestRect = normalizeMarqueeRect(startWorld, toWorldPoint(ev.clientX, ev.clientY));
      setMarquee(latestRect);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setMarquee(null);
      if (dragged && latestRect) {
        const hit = selectInMarquee(absDocNodes, doc.edges, latestRect);
        select(
          Array.from(new Set([...baseNodeIds, ...hit.nodeIds])),
          Array.from(new Set([...baseEdgeIds, ...hit.edgeIds]))
        );
      } else if (!isAdditive) {
        select([], []);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // OP-06: double-click on the empty canvas spawns the last created object type
  const handleViewportDoubleClick = (e: React.MouseEvent) => {
    if (!isEditingMode) return;
    if (toolMode !== 'select' && toolMode !== 'connect') return;
    const st = useProjectStore.getState();
    // Only the Diagram that owns the interaction spawns: the focused one, a nested one, or the
    // single Page-selected host. Otherwise the double-click belongs to the Page (e.g. Logical
    // Group editing) and must keep bubbling to it.
    const ownsInteraction =
      st.focusedDiagramId === diagramPath[0] ||
      diagramPath.length > 1 ||
      (st.selectedNodeIds.length === 1 && st.selectedNodeIds[0] === diagramPath[0]);
    if (!ownsInteraction) return;
    e.stopPropagation();
    const world = toWorldPoint(e.clientX, e.clientY);
    const payload = buildLastCreatedTypePayload(st.lastCreatedNodeType || 'shape', world, {
      isDark,
      shapeType: st.lastCreatedShapeType || 'rounded',
      diagramKind: st.lastCreatedDiagramKind || 'flowchart',
    });
    addDiagramInnerNode(diagramPath, payload);
  };

  // ---------------------------------------------------------------------------------------------
  // Node interaction: connect tool, selection, drag
  // ---------------------------------------------------------------------------------------------
  const handleInnerNodeMouseDown = (e: React.MouseEvent, innerNode: NeuroNode) => {
    if (!isEditingMode || e.button !== 0) return;
    e.stopPropagation();

    if (toolMode === 'connect') {
      if (!connectorSourceId) {
        setConnectorSourceId(innerNode.id);
      } else if (connectorSourceId !== innerNode.id) {
        addDiagramInnerEdge(diagramPath, {
          source: connectorSourceId,
          target: innerNode.id,
          type: defaultEdgeRoutingType,
          data: { routingType: defaultEdgeRoutingType, arrowEnd: true },
        });
        setConnectorSourceId(null);
        setToolMode('select');
      }
      return;
    }

    const gid = innerNode.groupId || innerNode.data?.groupId;
    // In-group individual editing (double-click a member): clicks pick a single member
    const inGroupEditing = Boolean(gid && editingGroupId === gid);
    const groupMembers =
      gid && !inGroupEditing
        ? doc.nodes.filter((n) => (n.groupId || n.data?.groupId) === gid).map((n) => n.id)
        : [innerNode.id];

    let nextSelectedIds: string[];
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      const base = new Set(selectedNodeIdSet);
      if (base.has(innerNode.id)) {
        for (const m of groupMembers) base.delete(m);
      } else {
        for (const m of groupMembers) base.add(m);
      }
      nextSelectedIds = Array.from(base);
    } else if (selectedNodeIdSet.has(innerNode.id)) {
      nextSelectedIds = Array.from(selectedNodeIdSet);
    } else {
      nextSelectedIds = groupMembers;
    }

    setActiveDiagramSelection({
      diagramPath,
      nodeIds: nextSelectedIds,
      edgeIds: [],
      editingItemId: null,
      editingInitialValue: null,
      editingEdgeId: null,
      editingGroupId: inGroupEditing ? editingGroupId : null,
    });

    // A Frame carries its children (relative positions): never move a child twice
    const movableIds = excludeMovedDescendants(doc.nodes, nextSelectedIds).filter((nid) => {
      const n = doc.nodes.find((item) => item.id === nid);
      return n && !n.locked && !n.data?.locked;
    });
    if (movableIds.length === 0) return;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const worldScale = getWorldScale() || 1;
    const origPositions = new Map<string, Point>();
    for (const nid of movableIds) {
      const n = doc.nodes.find((item) => item.id === nid);
      if (n) origPositions.set(nid, { ...n.position });
    }
    const primaryOrig = origPositions.get(innerNode.id);
    const primaryAbs = absDocNodes.find((n) => n.id === innerNode.id)?.position ?? primaryOrig;
    const otherRects = absDocNodes
      .filter((n) => !movableIds.includes(n.id))
      .map((n) => ({
        id: n.id,
        x: n.position.x,
        y: n.position.y,
        width: n.width ?? 160,
        height: n.height ?? 60,
      }));

    let latestOverrides: Record<string, Point> | null = null;
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startClientX) / worldScale;
      const dy = (ev.clientY - startClientY) / worldScale;
      if (!moved && Math.hypot(dx * worldScale, dy * worldScale) < 3) return;
      moved = true;

      let snapDx = dx;
      let snapDy = dy;
      if (primaryOrig && primaryAbs && !(ev.metaKey || ev.ctrlKey)) {
        const snap = computeDragSnap(
          {
            id: innerNode.id,
            x: primaryAbs.x + dx,
            y: primaryAbs.y + dy,
            width: innerNode.width ?? 160,
            height: innerNode.height ?? 60,
          },
          otherRects,
          { snapToObjects: true, snapToGrid: false }
        );
        snapDx = snap.x - primaryAbs.x;
        snapDy = snap.y - primaryAbs.y;
        setInnerGuides(snap.guides);
      } else {
        setInnerGuides([]);
      }

      const nextOverrides: Record<string, Point> = {};
      for (const [nid, orig] of origPositions.entries()) {
        nextOverrides[nid] = { x: orig.x + snapDx, y: orig.y + snapDy };
      }
      latestOverrides = nextOverrides;
      setDragOverrides(nextOverrides);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragOverrides(null);
      setInnerGuides([]);
      if (moved && latestOverrides) {
        moveDiagramInnerNodes(
          diagramPath,
          Object.entries(latestOverrides).map(([id, position]) => ({ id, position }))
        );
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ---------------------------------------------------------------------------------------------
  // Resize (shared 8-direction handles) and Line endpoint / rotate handles
  // ---------------------------------------------------------------------------------------------
  const startResize = (e: React.MouseEvent, node: NeuroNode, dir: ResizeDirection) => {
    if (!isEditingMode || e.button !== 0) return;
    if (node.locked || node.data?.locked) return;
    if (node.type === 'frame' && node.data?.collapsed) return;
    e.stopPropagation();
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const worldScale = getWorldScale() || 1;
    const ownNode = doc.nodes.find((n) => n.id === node.id) ?? node;
    const start = {
      x: ownNode.position.x,
      y: ownNode.position.y,
      width: node.width ?? 160,
      height: node.height ?? 60,
    };
    const isImage = node.type === 'image';
    const isContainer = node.type === 'diagram' || node.type === 'mindmap';
    const constraints = {
      minWidth: isContainer ? 240 : 60,
      minHeight: isContainer ? 160 : 32,
      maxWidth: 2400,
      maxHeight: 1800,
    };
    let latest: Bounds = start;

    const compute = (ev: MouseEvent) =>
      computeResizedBounds(
        start,
        dir,
        (ev.clientX - startX) / worldScale,
        (ev.clientY - startY) / worldScale,
        { ...constraints, shiftKey: isImage ? !ev.shiftKey : ev.shiftKey }
      );

    const onMove = (ev: MouseEvent) => {
      latest = compute(ev);
      setBoundsOverrides({ [node.id]: latest });
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      latest = compute(ev);
      setBoundsOverrides(null);
      if (
        latest.width !== start.width ||
        latest.height !== start.height ||
        latest.x !== start.x ||
        latest.y !== start.y
      ) {
        if (node.type === 'frame') {
          // Same as the Page: the new outline captures enclosed objects and releases the rest
          resizeDiagramFrame(diagramPath, node.id, {
            x: latest.x,
            y: latest.y,
            width: latest.width,
            height: latest.height,
          });
        } else {
          updateDiagramInnerNode(diagramPath, node.id, {
            position: { x: latest.x, y: latest.y },
            width: latest.width,
            height: latest.height,
          });
        }
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startLineEndpointDrag = (
    e: React.MouseEvent,
    node: NeuroNode,
    endpoint: 'start' | 'end'
  ) => {
    if (e.button !== 0 || !isEditingMode) return;
    e.stopPropagation();
    e.preventDefault();
    const worldScale = getWorldScale() || 1;
    const startW = node.width ?? 160;
    const startH = node.height ?? 32;
    const startRot = node.data?.rotation ?? 0;
    const center = { x: node.position.x + startW / 2, y: node.position.y + startH / 2 };
    const frameOffset = frameOffsetOf(node);
    const startX = e.clientX;
    const startY = e.clientY;
    let latest: Bounds | null = null;

    const compute = (ev: MouseEvent): Bounds => {
      const next = computeLineEndpointDrag({
        center,
        length: startW,
        rotationDeg: startRot,
        endpoint,
        delta: { x: (ev.clientX - startX) / worldScale, y: (ev.clientY - startY) / worldScale },
        shiftKey: ev.shiftKey,
        minLength: 24,
      });
      return {
        x: Math.round(next.center.x - next.length / 2 - frameOffset.x),
        y: Math.round(next.center.y - startH / 2 - frameOffset.y),
        width: Math.round(next.length),
        height: startH,
        rotation: ev.shiftKey ? startRot : Math.round(next.rotationDeg),
      };
    };
    const onMove = (ev: MouseEvent) => {
      latest = compute(ev);
      setBoundsOverrides({ [node.id]: latest });
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      latest = compute(ev);
      setBoundsOverrides(null);
      updateDiagramInnerNode(diagramPath, node.id, {
        position: { x: latest.x, y: latest.y },
        width: latest.width,
        height: latest.height,
        data: { rotation: latest.rotation },
      });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startLineRotateDrag = (e: React.MouseEvent, node: NeuroNode) => {
    if (e.button !== 0 || !isEditingMode) return;
    e.stopPropagation();
    e.preventDefault();
    const nodeEl = (e.currentTarget as HTMLElement).closest('[data-diagram-inner-id]');
    const rect = nodeEl?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : e.clientX;
    const cy = rect ? rect.top + rect.height / 2 : e.clientY;
    let latestRotation = node.data?.rotation ?? 0;
    const rotateOffset = frameOffsetOf(node);
    const onMove = (ev: MouseEvent) => {
      const raw = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
      latestRotation = snapLineRotationAngle(raw, ev.shiftKey);
      setBoundsOverrides({
        [node.id]: {
          x: node.position.x - rotateOffset.x,
          y: node.position.y - rotateOffset.y,
          width: node.width ?? 160,
          height: node.height ?? 32,
          rotation: latestRotation,
        },
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setBoundsOverrides(null);
      updateDiagramInnerNode(diagramPath, node.id, { data: { rotation: latestRotation } });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ---------------------------------------------------------------------------------------------
  // 4-edge `+` ConnectorHandles: click quick-adds a neighbor, drag connects to another object
  // ---------------------------------------------------------------------------------------------
  const startConnectorHandleDrag = (
    e: React.MouseEvent,
    node: NeuroNode,
    direction: PlacementDirection
  ) => {
    if (!isEditingMode || e.button !== 0) return;
    const startClient = { x: e.clientX, y: e.clientY };
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.hypot(ev.clientX - startClient.x, ev.clientY - startClient.y) < 4) return;
      moved = true;
      // Live preview: the object under the cursor is the snap target (never the source itself)
      const overId =
        typeof document !== 'undefined'
          ? (document
              .elementFromPoint(ev.clientX, ev.clientY)
              ?.closest('[data-diagram-inner-id]')
              ?.getAttribute('data-diagram-inner-id') ?? null)
          : null;
      setConnectDrag({
        sourceId: node.id,
        direction,
        cursor: toWorldPoint(ev.clientX, ev.clientY),
        targetId: overId && overId !== node.id ? overId : null,
      });
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setConnectDrag(null);
      const st = useProjectStore.getState();
      const live = resolveDiagramByPath(st.nodes, diagramPath);
      if (!live) return;
      if (!moved) {
        const liveAbs = withAbsolutePositions(live.doc.nodes);
        const plan = planDirectionalSpawn(
          liveAbs.find((n) => n.id === node.id) ?? node,
          direction,
          {
            nodes: liveAbs,
            edges: live.doc.edges,
            lastDirection: st.lastDirection || 'right',
            defaultRouting: st.defaultEdgeRoutingType || 'smoothstep',
          }
        );
        st.setLastDirection(direction);
        st.addDiagramConnectedNode(diagramPath, plan.node, plan.edge);
        return;
      }
      const hit = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest('[data-diagram-inner-id]') as HTMLElement | null;
      const targetId = hit?.getAttribute('data-diagram-inner-id');
      if (!targetId || targetId === node.id || !viewportRef.current?.contains(hit)) return;
      const target = withAbsolutePositions(live.doc.nodes).find((n) => n.id === targetId);
      if (!target) return;
      // Same nearest-side rule the live preview snapped to
      const targetHandle: PlacementDirection = nearestSide(target, toWorldPoint(ev.clientX, ev.clientY));
      st.addDiagramInnerEdge(diagramPath, {
        source: node.id,
        target: targetId,
        sourceHandle: direction,
        targetHandle: targetHandle || OPPOSITE_HANDLE[direction],
        type: st.defaultEdgeRoutingType || 'smoothstep',
        data: { routingType: st.defaultEdgeRoutingType || 'smoothstep', arrowEnd: true },
      });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ---------------------------------------------------------------------------------------------
  // Derived render data
  // ---------------------------------------------------------------------------------------------
  const liveNodes = useMemo(() => {
    if (!dragOverrides && !boundsOverrides) return doc.nodes;
    return doc.nodes.map((n) => {
      const b = boundsOverrides?.[n.id];
      if (b) {
        return {
          ...n,
          position: { x: b.x, y: b.y },
          width: b.width,
          height: b.height,
          data: b.rotation !== undefined ? { ...n.data, rotation: b.rotation } : n.data,
        };
      }
      const p = dragOverrides?.[n.id];
      if (p) return { ...n, position: p };
      // While a Frame outline is resized from its top / left edge, its children keep their place
      const parentBounds = n.parentId ? boundsOverrides?.[n.parentId] : undefined;
      const parentStored = n.parentId ? doc.nodes.find((x) => x.id === n.parentId) : undefined;
      if (parentBounds && parentStored) {
        return {
          ...n,
          position: {
            x: n.position.x - (parentBounds.x - parentStored.position.x),
            y: n.position.y - (parentBounds.y - parentStored.position.y),
          },
        };
      }
      return n;
    });
  }, [doc.nodes, dragOverrides, boundsOverrides]);

  // Frame children store a Frame-relative position (Page parity); everything that is drawn,
  // hit-tested, snapped or marquee-selected works on absolute positions.
  const renderNodes = useMemo(() => withAbsolutePositions(liveNodes), [liveNodes]);
  const absDocNodes = useMemo(
    () => withAbsolutePositions(doc.nodes).filter((n) => !n.hidden),
    [doc.nodes]
  );
  /** Offset between a node's absolute (rendered) position and its stored Frame-relative one. */
  const frameOffsetOf = (node: NeuroNode): Point => {
    const own = doc.nodes.find((n) => n.id === node.id);
    return own
      ? { x: node.position.x - own.position.x, y: node.position.y - own.position.y }
      : { x: 0, y: 0 };
  };

  // Selection / Logical Group outlines work on absolute geometry (Frame children are relative)
  const boundsNodes = useMemo(
    () =>
      renderNodes
        .filter((n) => !n.hidden)
        .map((n) => ({ ...n, parentId: undefined })) as NeuroNode[],
    [renderNodes]
  );
  const groupMemberIds = (gid: string) =>
    boundsNodes.filter((n) => (n.groupId || n.data?.groupId) === gid).map((n) => n.id);
  const selectionBounds = useMemo(
    () =>
      isEditingMode && !suspended ? computeSelectionBounds(boundsNodes, selectedNodeIds) : null,
    [boundsNodes, selectedNodeIds, isEditingMode, suspended]
  );
  const hoveredGroupBounds = useMemo(() => {
    if (!isEditingMode || suspended || !hoveredGroupId) return null;
    if (selectionBounds?.isGroup && selectionBounds.groupId === hoveredGroupId) return null;
    if (editingGroupId === hoveredGroupId) return null;
    const ids = groupMemberIds(hoveredGroupId);
    return ids.length >= 2 ? computeSelectionBounds(boundsNodes, ids) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundsNodes, hoveredGroupId, selectionBounds, editingGroupId, isEditingMode, suspended]);
  const editingGroupBounds = useMemo(() => {
    if (!editingGroupId) return null;
    const ids = groupMemberIds(editingGroupId);
    return ids.length >= 2 ? computeSelectionBounds(boundsNodes, ids) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundsNodes, editingGroupId]);
  const styledGroupBoxes = useMemo(() => {
    const styles = doc.groupStyles;
    if (!styles) return [];
    const boxes: Array<{
      groupId: string;
      x: number;
      y: number;
      width: number;
      height: number;
      backgroundColor?: string;
      borderColor?: string;
      borderWidth?: number;
    }> = [];
    for (const [gid, gStyle] of Object.entries(styles)) {
      const hasBg = gStyle.backgroundColor && gStyle.backgroundColor !== 'transparent';
      const hasBorder = gStyle.borderColor && gStyle.borderColor !== 'transparent';
      if (!hasBg && !hasBorder) continue;
      const ids = boundsNodes
        .filter((n) => (n.groupId || n.data?.groupId) === gid)
        .map((n) => n.id);
      const b = ids.length >= 2 ? computeSelectionBounds(boundsNodes, ids) : null;
      if (!b) continue;
      boxes.push({
        groupId: gid,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        backgroundColor: gStyle.backgroundColor,
        borderColor: gStyle.borderColor,
        borderWidth: gStyle.borderWidth ?? 2,
      });
    }
    return boxes;
  }, [doc.groupStyles, boundsNodes]);

  const connectRouting = defaultEdgeRoutingType || 'smoothstep';
  const connectPreview = useMemo(() => {
    if (!connectDrag) return null;
    const visible = renderNodes.filter((n) => !n.hidden);
    const source = visible.find((n) => n.id === connectDrag.sourceId);
    if (!source) return null;
    return computeConnectPreview({
      source,
      direction: connectDrag.direction,
      cursor: connectDrag.cursor,
      routingType: connectRouting,
      nodes: visible,
      target: connectDrag.targetId ? visible.find((n) => n.id === connectDrag.targetId) : null,
    });
  }, [connectDrag, renderNodes, connectRouting]);

  const layerEdges = useMemo(
    () =>
      doc.edges
        .filter((edge) => !(edge as { hidden?: boolean }).hidden)
        .map((edge) => ({
          ...edge,
          data: { ...edge.data, edgeKind: 'connector' as const },
        })),
    [doc.edges]
  );

  const nodeBarScope = useMemo(
    () =>
      buildDiagramNodeBarScope(
        diagramPath,
        { ...doc, nodes: liveNodes },
        selectedNodeIds,
        getWorldScale()
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myPathKey, doc, liveNodes, selectedNodeIds, vp.zoom]
  );
  const edgeBarScope = useMemo(
    () => buildDiagramEdgeBarScope(diagramPath, doc, isDark),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myPathKey, doc, isDark]
  );

  const primarySelectedId = selectedNodeIds.find((id) => renderNodes.some((n) => n.id === id));
  const primaryEdgeId =
    selectedNodeIds.length === 0 ? selectedEdgeIds.find((id) => doc.edges.some((e) => e.id === id)) : undefined;
  const barBelow = (() => {
    const n = renderNodes.find((x) => x.id === primarySelectedId);
    if (!n) return false;
    return n.position.y * (vp.zoom || 1) + vp.y < 64;
  })();

  const edgeLabelAnchor = (edgeId: string | null | undefined): Point | null => {
    if (!edgeId) return null;
    const edge = layerEdges.find((e) => e.id === edgeId);
    const src = renderNodes.find((n) => n.id === edge?.source);
    const tgt = renderNodes.find((n) => n.id === edge?.target);
    if (!edge || !src || !tgt) return null;
    const geom = buildMindMapEdgePath(
      src,
      tgt,
      edge.data?.routingType,
      {
        isBranch: false,
        sourceHandle: edge.sourceHandle,
        targetHandle: edge.targetHandle,
        strokeWidth: edge.data?.strokeWidth ?? 2,
      },
      renderNodes,
      { ...edge.data, label: edge.label }
    );
    return { x: geom.labelX, y: geom.labelY };
  };

  const hasFab =
    isEditingMode &&
    !suspended &&
    ((primarySelectedId && !editingInnerId) || (primaryEdgeId && !editingEdgeId));
  const edgeBarAnchor = hasFab && primaryEdgeId ? edgeLabelAnchor(primaryEdgeId) : null;
  const edgeInputAnchor = editingEdgeId ? edgeLabelAnchor(editingEdgeId) : null;

  const drawOutline = useMemo(
    () =>
      drawPoints.length > 1
        ? getSvgPathFromStroke(
            getStroke(drawPoints, {
              size: 6,
              thinning: 0.5,
              smoothing: 0.5,
              streamline: 0.5,
              simulatePressure: true,
            })
          )
        : '',
    [drawPoints]
  );

  const cursorClass =
    doc.mode === 'reading'
      ? 'cursor-grab active:cursor-grabbing'
      : CLICK_TO_CREATE_TOOLS.has(toolMode) || toolMode === 'connect' || toolMode === 'draw'
      ? 'cursor-crosshair'
      : 'cursor-default';

  return (
    <div
      ref={viewportRef}
      data-diagram-viewport="true"
      data-diagram-path={myPathKey}
      onMouseDown={handleViewportMouseDown}
      onDoubleClick={handleViewportDoubleClick}
      onContextMenu={(e) => e.preventDefault()}
      style={{ width: frameWidth, height: frameHeight }}
      className={`nodrag nopan relative w-full h-full overflow-hidden select-none ${cursorClass}`}
    >
      <div
        ref={worldRef}
        data-diagram-world="true"
        style={{
          transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute top-0 left-0 w-full h-full"
      >
        {/* Styled Logical Group backgrounds / borders (transparent by default), behind everything */}
        {styledGroupBoxes.map((box) => (
          <div
            key={box.groupId}
            data-testid={`diagram-logical-group-box-${box.groupId}`}
            style={{
              left: box.x,
              top: box.y,
              width: box.width,
              height: box.height,
              backgroundColor: box.backgroundColor || 'transparent',
              borderColor: box.borderColor || 'transparent',
              borderWidth: box.borderColor ? box.borderWidth ?? 2 : 0,
              borderStyle: 'solid',
              zIndex: 0,
            }}
            className="absolute pointer-events-none rounded-2xl"
          />
        ))}

        {/* Connector layer: the same Page-geometry renderer used for MindMap connectors */}
        <MindMapEdgeSvgLayer
          nodes={renderNodes}
          edges={layerEdges as NeuroEdge[]}
          selectedEdgeIds={selectedEdgeIdSet}
          isDark={isDark}
          isReading={!isEditingMode}
          worldScale={vp.zoom || 1}
          onSelectEdge={(edge, ev) => {
            if (!isEditingMode) return;
            if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
              const next = selectedEdgeIdSet.has(edge.id)
                ? selectedEdgeIds.filter((id) => id !== edge.id)
                : [...selectedEdgeIds, edge.id];
              select([], next);
            } else {
              select([], [edge.id]);
            }
          }}
          onDoubleClickEdge={(edge) => {
            if (!isEditingMode) return;
            useProjectStore.getState().beginConnectorLabelEdit(diagramPath, edge.id);
          }}
          onUpdateEdge={(edgeId, patch) => {
            if (!isEditingMode) return;
            updateDiagramInnerEdge(diagramPath, edgeId, patch);
          }}
        />

        {(innerGuides.length > 0 || connectPreview) && (
          <svg
            className="absolute top-0 left-0 overflow-visible pointer-events-none"
            width={1}
            height={1}
          >
            {innerGuides.map((g, idx) =>
              g.orientation === 'vertical' ? (
                <line
                  key={`vg-${idx}`}
                  x1={g.position}
                  y1={g.start}
                  x2={g.position}
                  y2={g.end}
                  stroke="#06b6d4"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              ) : (
                <line
                  key={`hg-${idx}`}
                  x1={g.start}
                  y1={g.position}
                  x2={g.end}
                  y2={g.position}
                  stroke="#06b6d4"
                  strokeWidth={1}
                  strokeDasharray="4 3"
                />
              )
            )}
            {connectPreview && (
              <ConnectPreviewPath preview={connectPreview} routingType={connectRouting} />
            )}
          </svg>
        )}

        {renderNodes.map((innerNode) => {
          if (innerNode.hidden) return null;
          const w = innerNode.width ?? 160;
          const h = innerNode.height ?? 60;
          const isSelected = selectedNodeIdSet.has(innerNode.id);
          const isOutOfScopeHighlighted = pendingOutOfScopeSet.has(innerNode.id);
          const isLocked = Boolean(innerNode.locked || innerNode.data?.locked);
          const isEditingThis = editingInnerId === innerNode.id;
          const type = innerNode.type;
          const isContainer = type === 'diagram' || type === 'mindmap';
          const isLine = type === 'line';
          const isFreehand = type === 'freehand';
          const isPrimary = primarySelectedId === innerNode.id;
          const labelEditor = {
            isEditing: isEditingThis,
            draft: editingDraft,
            onDraftChange: setEditingDraft,
            onCommit: commitInnerEdit,
            onCancel: cancelInnerEdit,
            inputRef: editInputRef,
          };

          return (
            <div
              key={innerNode.id}
              data-testid={`diagram-inner-node-${innerNode.id}`}
              data-out-of-scope-highlight={isOutOfScopeHighlighted ? 'true' : undefined}
              data-diagram-inner-id={innerNode.id}
              data-inner-type={type}
              onMouseDown={(e) => handleInnerNodeMouseDown(e, innerNode)}
              onMouseEnter={() =>
                setHoveredGroupId(innerNode.groupId || innerNode.data?.groupId || null)
              }
              onMouseLeave={() => setHoveredGroupId(null)}
              onDoubleClick={(e) => {
                if (!isEditingMode) return;
                e.stopPropagation();
                // Double-click a Logical Group member: in-group individual editing (Page parity)
                const memberGid = innerNode.groupId || innerNode.data?.groupId;
                if (memberGid && editingGroupId !== memberGid) {
                  setActiveDiagramSelection({
                    diagramPath,
                    nodeIds: [innerNode.id],
                    edgeIds: [],
                    editingItemId: null,
                    editingInitialValue: null,
                    editingGroupId: memberGid,
                  });
                  return;
                }
                if (isLocked) return;
                if (TEXT_EDITABLE_TYPES.has(type)) beginEdit(innerNode.id);
              }}
              style={{
                position: 'absolute',
                left: innerNode.position.x,
                top: innerNode.position.y,
                width: w,
                height: h,
                zIndex: innerNode.zIndex ?? (type === 'frame' ? 0 : 1),
              }}
              className={`group group/dgnode ${
                isEditingMode ? 'pointer-events-auto' : 'pointer-events-none'
              } ${
                isOutOfScopeHighlighted
                  ? 'ring-2 ring-amber-400 shadow-lg shadow-amber-500/30 animate-pulse rounded-lg'
                  : isSelected && !isContainer && !isLine
                  ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-900 shadow-[0_0_15px_rgba(6,182,212,0.6)] rounded-lg'
                  : ''
              } ${
                connectorSourceId === innerNode.id || connectPreview?.targetId === innerNode.id
                  ? 'ring-2 ring-emerald-400 rounded-lg'
                  : ''
              }`}
            >
              {type === 'shape' || !type ? (
                <InnerShapeBody node={innerNode} width={w} height={h} isDark={isDark} {...labelEditor} />
              ) : type === 'text' ? (
                <InnerTextBody node={innerNode} width={w} height={h} isDark={isDark} {...labelEditor} />
              ) : type === 'frame' ? (
                <InnerFrameBody
                  node={innerNode}
                  width={w}
                  height={h}
                  isDark={isDark}
                  {...labelEditor}
                  onToggleFold={
                    isEditingMode && !isLocked
                      ? () => toggleDiagramFrameFold(diagramPath, innerNode.id)
                      : undefined
                  }
                  childrenCount={doc.nodes.filter((n) => n.parentId === innerNode.id).length}
                />
              ) : isLine ? (
                <InnerLineBody
                  node={innerNode}
                  width={w}
                  height={h}
                  isSelected={isSelected && selectedNodeIds.length <= 1}
                  disabled={isLocked || !isEditingMode}
                  onEndpointMouseDown={(e, endpoint) => startLineEndpointDrag(e, innerNode, endpoint)}
                  onRotateMouseDown={(e) => startLineRotateDrag(e, innerNode)}
                />
              ) : type === 'image' ? (
                <div className="absolute inset-0">
                  <MindMapInnerImageContent
                    node={innerNode}
                    isDark={isDark}
                    isReading={!isEditingMode}
                    projectId={projectId}
                    onUpdateImageData={(patch, dims) =>
                      updateDiagramInnerNode(diagramPath, innerNode.id, {
                        ...(dims ? { width: dims.width, height: dims.height } : {}),
                        data: patch,
                      })
                    }
                  />
                  <ImageCaption
                    id={innerNode.id}
                    width={w}
                    data={innerNode.data}
                    isDark={isDark}
                    isNodeSelected={isSelected}
                    editable={isEditingMode && !isLocked}
                    onCommit={(caption) =>
                      updateDiagramInnerNode(diagramPath, innerNode.id, { data: { caption } })
                    }
                  />
                </div>
              ) : type === 'diagram' ? (
                <DiagramContainerBox
                  node={innerNode}
                  diagramPath={[...diagramPath, innerNode.id]}
                  parentPath={diagramPath}
                  isOuterSelected={isSelected}
                  isDark={isDark}
                  onResizeMouseDown={(e, dir) => startResize(e, innerNode, dir)}
                  resizeSuppressed={isConnectorEndpointNode(innerNode.id, selectedEdgeIds, (eid) =>
                    doc.edges.find((e) => e.id === eid)
                  )}
                />
              ) : type === 'mindmap' ? (
                <MindMapContainerBox
                  node={innerNode}
                  mindmapPath={[...diagramPath, innerNode.id]}
                  isOuterSelected={isSelected}
                  isDark={isDark}
                  onResizeMouseDown={(e, dir) => startResize(e, innerNode, dir)}
                  onSelectSelf={() => select([innerNode.id])}
                  resizeSuppressed={isConnectorEndpointNode(innerNode.id, selectedEdgeIds, (eid) =>
                    doc.edges.find((e) => e.id === eid)
                  )}
                />
              ) : isFreehand ? (
                <FreehandBody node={innerNode} />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-xs">
                  {innerNode.data?.label}
                </div>
              )}

              {/* Shared 8-direction Resize handles + 4-edge `+` ConnectorHandles (Page parity) */}
              {isEditingMode && !isContainer && !isLine && !isFreehand && (
                <ResizeHandles
                  isSelected={isSelected}
                  testIdPrefix="diagram-inner"
                  onResizeMouseDown={(e, dir) => startResize(e, innerNode, dir)}
                  disabled={
                    isLocked ||
                    (type === 'frame' && Boolean(innerNode.data?.collapsed)) ||
                    isConnectorEndpointNode(innerNode.id, selectedEdgeIds, (eid) =>
                      doc.edges.find((e) => e.id === eid)
                    )
                  }
                  hoverGroupClassName="group-hover/dgnode:opacity-100"
                />
              )}
              {isEditingMode && !isContainer && !isFreehand && !isLine && type !== 'frame' && !isLocked && (
                <InnerConnectorHandles
                  nodeId={innerNode.id}
                  suppressed={isConnectorEndpointNode(innerNode.id, selectedEdgeIds, (eid) =>
                    doc.edges.find((e) => e.id === eid)
                  )}
                  onConnectDragStart={(e, dir) => startConnectorHandleDrag(e, innerNode, dir)}
                />
              )}
              {isEditingMode && type === 'frame' && !isLocked && (
                <InnerConnectorHandles
                  nodeId={innerNode.id}
                  suppressed={isConnectorEndpointNode(innerNode.id, selectedEdgeIds, (eid) =>
                    doc.edges.find((e) => e.id === eid)
                  )}
                  onConnectDragStart={(e, dir) => startConnectorHandleDrag(e, innerNode, dir)}
                />
              )}

              {isLocked && <Lock className="w-2.5 h-2.5 text-amber-500 absolute top-1 right-1 z-20" />}

              {/* Floating Action Bar directly above the selected inner object (below it when
                  there is no room above), identical to the Page bar */}
              {hasFab && isPrimary && (
                <div data-testid={`diagram-inner-floating-bar-${diagramId}`}>
                  <NodeFloatingActionBar
                    nodeId={innerNode.id}
                    nodeIds={selectedNodeIds}
                    scope={nodeBarScope}
                    placement={barBelow ? 'below' : 'above'}
                  />
                </div>
              )}
            </div>
          );
        })}

        {/* Selected Connector endpoint / control handles: above every inner node (full circle, wins hit-test) */}
        <MindMapEdgeSvgLayer
          layer="handles"
          nodes={renderNodes}
          edges={layerEdges as NeuroEdge[]}
          selectedEdgeIds={selectedEdgeIdSet}
          isDark={isDark}
          isReading={!isEditingMode}
          worldScale={vp.zoom || 1}
          onHandleGestureStart={beginHistoryGesture}
          onSelectEdge={() => {}}
          onUpdateEdge={(edgeId, patch) => {
            if (!isEditingMode) return;
            updateDiagramInnerEdge(diagramPath, edgeId, patch);
          }}
        />

        {hasFab && edgeBarAnchor && primaryEdgeId && (
          <DraggableDiagramEdgeBar
            key={selectedEdgeIds.join('|')}
            diagramId={diagramId}
            anchor={edgeBarAnchor}
            zoom={getWorldScale()}
            scope={edgeBarScope}
            edgeIds={selectedEdgeIds}
          />
        )}

        {editingEdgeId && edgeInputAnchor && (
          <input
            ref={edgeInputRef}
            data-testid="diagram-edge-label-input"
            value={edgeDraft}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onChange={(e) => setEdgeDraft(e.target.value)}
            onBlur={commitEdgeLabel}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                commitEdgeLabel();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.nativeEvent.stopImmediatePropagation?.();
                if (selectionBelongsHere && activeDiagramSelection) {
                  setActiveDiagramSelection({ ...activeDiagramSelection, editingEdgeId: null });
                }
              }
            }}
            className={`absolute z-40 w-28 text-center text-xs px-1 py-0.5 rounded border outline-none ${
              isDark
                ? 'bg-slate-950 border-cyan-500 text-white'
                : 'bg-white border-cyan-500 text-slate-900'
            }`}
            style={{
              left: edgeInputAnchor.x,
              top: edgeInputAnchor.y,
              transform: 'translate(-50%, -50%)',
            }}
          />
        )}

        {hoveredGroupBounds && (
          <div
            data-testid="diagram-group-hover-preview"
            style={{
              left: hoveredGroupBounds.x,
              top: hoveredGroupBounds.y,
              width: hoveredGroupBounds.width,
              height: hoveredGroupBounds.height,
              zIndex: 999990,
            }}
            className="absolute pointer-events-none rounded-2xl border-2 border-dashed border-cyan-400/60 bg-cyan-400/5"
          />
        )}

        {editingGroupBounds && (
          <div
            data-testid="diagram-editing-group-bounding-box"
            style={{
              left: editingGroupBounds.x,
              top: editingGroupBounds.y,
              width: editingGroupBounds.width,
              height: editingGroupBounds.height,
              zIndex: 999990,
            }}
            className="absolute pointer-events-none rounded-2xl border-2 border-dashed border-indigo-400/80 shadow-[0_0_16px_rgba(99,102,241,0.2)]"
          />
        )}

        {selectionBounds && (
          <div
            data-testid="diagram-selection-bounding-box"
            data-is-group={selectionBounds.isGroup ? 'true' : 'false'}
            style={{
              left: selectionBounds.x,
              top: selectionBounds.y,
              width: selectionBounds.width,
              height: selectionBounds.height,
              zIndex: 999999,
            }}
            className="absolute pointer-events-none rounded-2xl border-2 border-dashed border-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.3)]"
          />
        )}

        {marquee && (
          <div
            data-testid="diagram-marquee"
            className="absolute pointer-events-none border border-cyan-400 bg-cyan-400/10 z-30"
            style={{
              left: marquee.minX,
              top: marquee.minY,
              width: marquee.maxX - marquee.minX,
              height: marquee.maxY - marquee.minY,
            }}
          />
        )}

        {drawOutline && (
          <svg
            className="absolute top-0 left-0 overflow-visible pointer-events-none"
            width={1}
            height={1}
          >
            <path d={drawOutline} fill="#6366f1" opacity={0.9} />
          </svg>
        )}
      </div>
    </div>
  );
};

/** Freehand stroke: perfect-freehand outline of the stored points, following the node position. */
/**
 * Diagram connector Floating Action Bar with the Page's drag handle: before a manual drag it follows the
 * connector's label anchor; after, it locks at the dragged world coordinate (world layer is scaled, so
 * pointer deltas are divided by the measured world scale) until it unmounts. Keyed per selection.
 */
const DraggableDiagramEdgeBar: React.FC<{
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

const FreehandBody: React.FC<{ node: NeuroNode }> = ({ node }) => {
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

export interface DiagramContainerBoxProps {
  node: NeuroNode;
  isOuterSelected: boolean;
  isDark: boolean;
  onResizeMouseDown: (e: React.MouseEvent, dir: ResizeDirection) => void;
  showPageActionBar?: boolean;
  /** Full Diagram path. Defaults to `[node.id]` (a Diagram placed directly on the Page). */
  diagramPath?: string[];
  /** Set when this Diagram is hosted inside another Diagram (its host's path). */
  parentPath?: string[];
  /** A selected Diagram-inner Connector ends at this box: its resize handles stand down. */
  resizeSuppressed?: boolean;
}

export const DiagramContainerBox: React.FC<DiagramContainerBoxProps> = ({
  node,
  isOuterSelected,
  isDark,
  onResizeMouseDown,
  showPageActionBar = false,
  diagramPath: diagramPathProp,
  parentPath,
  resizeSuppressed = false,
}) => {
  const id = node.id;
  const pageConnectorEnd = useIsConnectorEndpointNode(id);
  const diagramPath = diagramPathProp ?? [id];
  const isNested = Boolean(parentPath);
  const isFocusedElsewhere = useProjectStore((s) => s.focusedDiagramId === diagramPath[0]);
  const data = node.data || ({} as NeuroNodeData);
  const doc: DiagramDocument = data.diagram || createDefaultDiagramDocument();

  const fitDiagramViewport = useProjectStore((s) => s.fitDiagramViewport);
  const setDiagramMode = useProjectStore((s) => s.setDiagramMode);
  const setFocusedDiagramPath = useProjectStore((s) => s.setFocusedDiagramPath);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const setActiveDiagramSelection = useProjectStore((s) => s.setActiveDiagramSelection);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const updateDiagramInnerNode = useProjectStore((s) => s.updateDiagramInnerNode);
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const storeActiveDiagramSelection = useProjectStore((s) => s.activeDiagramSelection);
  const activeDiagramSelection =
    typeof window === 'undefined'
      ? useProjectStore.getState().activeDiagramSelection
      : storeActiveDiagramSelection;

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(data.title || data.label || 'Untitled Diagram');
  const titleInputRef = useRef<HTMLInputElement>(null);

  const editingActive = isEditingTitle || isEditingStore;

  const selectionBelongsHere = Boolean(
    activeDiagramSelection && pathKey(activeDiagramSelection.diagramPath) === pathKey(diagramPath)
  );
  const hasInnerSelection =
    doc.mode !== 'reading' &&
    selectionBelongsHere &&
    Boolean(
      (activeDiagramSelection?.nodeIds.length ?? 0) > 0 ||
        (activeDiagramSelection?.edgeIds.length ?? 0) > 0
    );

  useEffect(() => {
    if (!editingActive) {
      setTitleDraft(data.title || data.label || 'Untitled Diagram');
    }
  }, [data.title, data.label, editingActive]);

  useEffect(() => {
    if (editingActive && titleInputRef.current) {
      titleInputRef.current.focus({ preventScroll: true });
      titleInputRef.current.select();
    }
  }, [editingActive]);

  const W = node.width ?? node.measured?.width ?? 520;
  const H = node.height ?? node.measured?.height ?? 340;
  const viewportHeight = Math.max(80, H - HEADER_HEIGHT);

  const surface = resolveDiagramContainerSurfaceStyle(data, isDark ? 'dark' : 'light');
  const resolvedTitleStyle = resolveNodeStyle(data, {
    fontSize: 12,
    textAlign: 'left',
    verticalAlign: 'middle',
  });
  const titleColor = data.color ?? data.style?.color;
  const isLocked = Boolean(node.locked || data.locked);

  const commitTitle = () => {
    if (!editingActive) return;
    const trimmed = titleDraft.trim() || 'Untitled Diagram';
    setIsEditingTitle(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    if (parentPath) {
      updateDiagramInnerNode(parentPath, id, { data: { title: trimmed, label: trimmed } });
    } else {
      updateNodeData(id, { title: trimmed, label: trimmed });
    }
  };

  const handleHeaderMouseDown = () => {
    if (parentPath) {
      setActiveDiagramSelection({
        diagramPath: parentPath,
        nodeIds: [id],
        edgeIds: [],
        editingItemId: null,
        editingInitialValue: null,
      });
      return;
    }
    setActiveDiagramSelection(null);
    if (useProjectStore.getState().selectionFilter.diagram ?? true) {
      setSelectedNodes([id]);
    }
  };

  const handleFitView = (e: React.MouseEvent) => {
    e.stopPropagation();
    fitDiagramViewport(diagramPath, W, viewportHeight);
  };

  const handleToggleMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDiagramMode(diagramPath, doc.mode === 'reading' ? 'editing' : 'reading');
  };

  const handleEnterFocus = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Path-based Focus: a Diagram inside a Diagram enters Focus at its own path
    setFocusedDiagramPath(diagramPath);
  };

  return (
    <div
      data-testid={`diagram-node-${id}`}
      data-diagram-container="true"
      data-mode={doc.mode}
      data-transparent={surface.isTransparent ? 'true' : 'false'}
      style={{
        width: W,
        height: H,
        backgroundColor: surface.backgroundColor,
        ...(isOuterSelected || surface.hasCustomBorder
          ? { borderColor: isOuterSelected ? '#06b6d4' : surface.borderColor }
          : {}),
        borderWidth: isOuterSelected ? Math.max(1.5, surface.borderWidth) : surface.borderWidth,
        borderStyle: surface.borderStyle,
        opacity: data.opacity ?? data.style?.opacity ?? 1,
      }}
      className={`group relative rounded-2xl flex flex-col overflow-visible transition-shadow pointer-events-auto ${
        isOuterSelected
          ? 'ring-2 ring-cyan-400/70 shadow-lg shadow-cyan-500/10'
          : surface.isTransparent
          ? 'border-transparent hover:border-slate-400/40'
          : 'shadow-sm'
      }`}
    >
      <ResizeHandles
        isSelected={isOuterSelected}
        testIdPrefix={isNested ? 'diagram-nested' : 'diagram'}
        onResizeMouseDown={onResizeMouseDown}
        disabled={isLocked || resizeSuppressed || pageConnectorEnd}
      />

      {showPageActionBar &&
        !isNested &&
        isOuterSelected &&
        selectedNodeCount <= 1 &&
        !hasInnerSelection && <NodeFloatingActionBar nodeId={id} />}

      <div
        data-testid={`diagram-header-${id}`}
        onMouseDown={handleHeaderMouseDown}
        className={`diagram-drag-handle h-[34px] shrink-0 px-2.5 flex items-center justify-between gap-2 rounded-t-2xl cursor-grab active:cursor-grabbing transition-opacity ${
          surface.isTransparent && !isOuterSelected
            ? 'opacity-85 group-hover:opacity-100'
            : 'opacity-100'
        } ${
          isDark
            ? surface.isTransparent
              ? 'bg-slate-900/45 text-slate-200 backdrop-blur-[2px]'
              : 'bg-slate-900/70 border-b border-slate-700/60 text-slate-100'
            : surface.isTransparent
            ? 'bg-white/60 text-slate-800 backdrop-blur-[2px]'
            : 'bg-slate-50/85 border-b border-slate-200/80 text-slate-800'
        }`}
      >
        <div
          className="flex gap-1.5 min-w-0 flex-1 self-stretch"
          style={{
            alignItems: verticalAlignToFlex(resolvedTitleStyle.verticalAlign),
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!isLocked) {
              setIsEditingTitle(true);
            }
          }}
        >
          <Workflow className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
          {editingActive ? (
            <input
              ref={titleInputRef}
              value={titleDraft}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setIsEditingTitle(false);
                  if (isEditingStore) setEditingNodeId(null);
                }
              }}
              data-testid={`diagram-title-input-${id}`}
              style={{
                fontSize: resolvedTitleStyle.fontSize,
                textAlign: resolvedTitleStyle.textAlign,
                ...(titleColor ? { color: titleColor } : {}),
              }}
              className={`nodrag nopan w-full flex-1 min-w-0 text-xs font-semibold px-1.5 py-0.5 rounded border outline-none ${
                isDark
                  ? 'bg-slate-950 border-cyan-500 text-white'
                  : 'bg-white border-cyan-500 text-slate-900'
              }`}
            />
          ) : (
            <span
              data-testid="diagram-title"
              style={{
                fontSize: resolvedTitleStyle.fontSize,
                textAlign: resolvedTitleStyle.textAlign,
                ...(titleColor ? { color: titleColor } : {}),
              }}
              className="text-xs font-semibold truncate flex-1 min-w-0"
            >
              {data.title || data.label || 'Untitled Diagram'}
            </span>
          )}
        </div>

        <div className="nodrag nopan flex items-center gap-1 shrink-0">
          <DiagramAutoLayoutControls
            diagramPath={diagramPath}
            doc={doc}
            isDark={isDark}
            variant="page"
          />

          <button
            type="button"
            onClick={handleToggleMode}
            data-testid={`diagram-mode-toggle-${id}`}
            title={
              doc.mode === 'reading'
                ? 'Reading Mode (Click to switch to Editing)'
                : 'Editing Mode (Click to switch to Reading)'
            }
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 cursor-pointer transition ${
              doc.mode === 'reading'
                ? 'bg-amber-500/20 text-amber-500 border border-amber-500/40'
                : isDark
                ? 'hover:bg-slate-800 text-slate-300'
                : 'hover:bg-slate-200/80 text-slate-600'
            }`}
          >
            {doc.mode === 'reading' ? (
              <>
                <BookOpen className="w-3 h-3" />
                <span>Reading</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </>
            )}
          </button>

          <DiagramMermaidControls
            diagramPath={diagramPath}
            doc={doc}
            isDark={isDark}
            variant="page"
          />

          <button
            type="button"
            onClick={handleFitView}
            data-testid={`diagram-fit-${id}`}
            title="Fit Diagram Content"
            className={`p-1 rounded cursor-pointer transition ${
              isDark
                ? 'hover:bg-slate-800 text-slate-300'
                : 'hover:bg-slate-200/80 text-slate-600'
            }`}
          >
            <Scan className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleEnterFocus}
            data-testid={`diagram-focus-${id}`}
            title="Focus Editing"
            className={`p-1 rounded cursor-pointer transition ${
              isDark
                ? 'hover:bg-indigo-500/25 text-indigo-400'
                : 'hover:bg-indigo-100 text-indigo-600'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="nodrag nopan flex-1 min-h-0 overflow-hidden rounded-b-2xl flex flex-row">
        <div className="flex-1 min-w-0 min-h-0 h-full">
          <DiagramViewportCanvas
            diagramPath={diagramPath}
            doc={doc}
            frameWidth={doc.mermaidPanelOpen ? Math.max(160, W - resolveMermaidPanelWidth(doc)) : W}
            frameHeight={viewportHeight}
            isDark={isDark}
            suspended={isFocusedElsewhere}
          />
        </div>
        {doc.mermaidPanelOpen && (
          <DiagramMermaidPanel
            diagramId={id}
            doc={doc}
            isDark={isDark}
            title={data.title || data.label || 'diagram'}
          />
        )}
      </div>
    </div>
  );
};

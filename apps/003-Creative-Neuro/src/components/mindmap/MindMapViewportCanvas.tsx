/**
 * Creative-Neuro Standalone MindMap Viewport Canvas & Container Box
 * Shared internal viewport renderer used by Direct/Reading Page container, nested MindMaps,
 * and MindMapFocusModal without circular imports or nested ReactFlow hooks.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  Crosshair,
  Edit3,
  Image as ImageIcon,
  Lock,
  Maximize2,
  MousePointer2,
  Scan,
  Spline,
  Square,
  Trash2,
  Type,
  Unlock,
  Workflow,
  LayoutGrid,
  Palette,
  Star,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  ArrowRight,
  ArrowLeft,
  ArrowLeftRight,
  Minus,
  Plus,
  GripVertical,
  Sparkles,
  RefreshCw,
  Wand2,
} from 'lucide-react';
import {
  DistributeHorizontalIcon,
  DistributeVerticalIcon,
  TextStylePalette,
} from '../canvas/NodeFloatingActionBar.tsx';
import {
  clampFontSize,
  resolveNodeStyle,
  verticalAlignToFlex,
} from '../canvas/nodes/nodeStyleUtils.ts';
import { RadialMindMapIcon } from '../icons/RadialMindMapIcon.tsx';
import {
  createWheelGestureGuard,
  sharedWheelGestureOwner,
} from '../../utils/canvasWheelViewport.ts';
import { useIsConnectorEndpointNode } from '../canvas/nodes/ConnectorHandles.tsx';
import { reportWheelConsumer } from '../../utils/wheelDebug.ts';
import type {
  EdgeRoutingType,
  MindMapDocument,
  MindMapLayoutDirection,
  NeuroEdge,
  NeuroNode,
  NeuroNodeData,
  NodeStyle,
  Point,
  ShapeType,
} from '../../types/index.ts';
import type { ActiveMindMapSelection } from '../../store/slices/types.ts';

let lastMindMapPointerPos: { x: number; y: number } | null = null;
import {
  buildMindMapEdgePath,
  clientPointToMindMapWorld,
  computeMindMapBoundaryBounds,
  computeMindMapDragPreview,
  computeMindMapLiveDragDocument,
  computeMindMapGroupDragPreview,
  computeMindMapGroupLiveDragDocument,
  getMindMapGroupDragSlotNodes,
  getMindMapDragSlotNodes,
  getMindMapGroupStructuralRoots,
  computeMindMapMarqueeSelection,
  computeMindMapSummaryBounds,
  computeMindMapViewportForFit,
  computeMindMapViewportToCenterNode,
  computeMindMapWheelViewport,
  createDefaultMindMapDocument,
  getMindMapDescendantCount,
  getMindMapParentId,
  getMindMapSubtreeIds,
  hasMindMapContentOverflow,
  isConnectorEndpointNode,
  resolveSiblingSpanSelection,
  type MindMapDragPreview,
  type MindMapPortSide,
  type AlignmentActionType,
} from '../../engine/index.ts';
import {
  importImageFile,
  isImageFile,
  isImageUrlCandidate,
} from '../../utils/imageImport.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { CONNECTOR_OPTIONS } from '../workspace/Toolbar.tsx';
import { subscribeMindMapTool } from '../workspace/ShortcutsHandler.tsx';
import { clipboardSurfaceKey, registerClipboardSurface } from '../../utils/clipboardSurfaces.ts';
import {
  CLIPBOARD_ACTIONS,
  getClipboardAction,
  runClipboardAction,
} from '../workspace/nodeClipboardController.ts';
import { NodeFloatingActionBar } from '../canvas/NodeFloatingActionBar.tsx';
// #291 AI images in MindMap Images
import { canEditImage, canRegenerateImage, type ImageScope } from '../../aiImages/index.ts';
import { openEditImageDialog } from '../aiImage/editImageDialogState.ts';
import { openGenerateImageDialog } from '../aiImage/generateImageDialogState.ts';
import { requestRegenerateImage } from '../aiImage/regenerateImageAction.ts';
import {
  ResizeHandles,
  computeResizedBounds,
  type ResizeDirection,
} from '../canvas/nodes/ResizeHandles.tsx';
import {
  InnerNodeResizeHandles,
  MINDMAP_INNER_COLOR_SWATCHES,
  MINDMAP_SHAPE_OPTIONS,
  MindMapEdgeSvgLayer,
  MindMapInnerDiagramContent,
  MindMapInnerImageContent,
  MindMapThemeMenu,
  renderInnerShapeBackdrop,
} from './MindMapInnerItems.tsx';
import { colorName, messages, mindMapSwatchName, useMessages } from '../../i18n/index.ts';
import { topicExpansionAvailability } from '../../ai/chat/topicExpansion.ts';
import { requestTopicExpansion } from '../aiChat/aiChatDraft.ts';

export interface MindMapSurfaceStyle {
  isTransparent: boolean;
  hasCustomBg: boolean;
  hasCustomBorder: boolean;
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  borderStyle: 'solid' | 'dashed' | 'dotted';
}

export function resolveMindMapSurfaceStyle(
  data: Partial<NeuroNodeData> | undefined,
  _themeMode: 'light' | 'dark'
): MindMapSurfaceStyle {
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

export type InnerToolType =
  | 'select'
  | 'text'
  | 'shape'
  | 'connect'
  | 'image'
  | 'diagram'
  | 'mindmap';

const MINDMAP_CONNECTOR_CYCLE_ORDER: EdgeRoutingType[] = ['smoothstep', 'straight', 'bezier'];

export function applyMindMapToolShortcut(
  current: { tool: InnerToolType; connectorType: EdgeRoutingType },
  requestedTool: InnerToolType
): {
  tool: InnerToolType;
  connectorType: EdgeRoutingType;
  cycledConnectorType: EdgeRoutingType | null;
  feedbackLabel: string | null;
} {
  if (requestedTool === 'connect' && current.tool === 'connect') {
    const idx = MINDMAP_CONNECTOR_CYCLE_ORDER.indexOf(current.connectorType);
    const nextRouting =
      MINDMAP_CONNECTOR_CYCLE_ORDER[(idx + 1) % MINDMAP_CONNECTOR_CYCLE_ORDER.length];
    return {
      tool: 'connect',
      connectorType: nextRouting,
      cycledConnectorType: nextRouting,
      feedbackLabel: messages().connectorTypes[nextRouting],
    };
  }
  return {
    tool: requestedTool,
    connectorType: current.connectorType,
    cycledConnectorType: null,
    feedbackLabel: null,
  };
}

export type MindMapRightClickAction =
  | { type: 'none' }
  | { type: 'open-viewport'; clientX: number; clientY: number }
  | { type: 'open-node'; nodeId: string; clientX: number; clientY: number };

export interface MindMapRightClickState {
  start: { x: number; y: number } | null;
  moved: boolean;
  pending: { clientX: number; clientY: number; targetNodeId: string | null } | null;
  readyToOpen: boolean;
  readyAt: number;
  lastDragEndedAt: number;
}

export type MindMapViewportMenuItemId =
  | 'select'
  | 'text'
  | 'shape'
  | 'connect'
  | 'image'
  | 'diagram'
  | 'mindmap'
  | 'fit'
  | 'back-to-main'
  | 'switch-editing'
  | 'enter-focus';

function resolveRightClickTargetAction(
  clientX: number,
  clientY: number,
  targetNodeId: string | null,
  mode: 'reading' | 'editing'
): MindMapRightClickAction {
  if (targetNodeId && mode === 'editing') {
    return { type: 'open-node', nodeId: targetNodeId, clientX, clientY };
  }
  return { type: 'open-viewport', clientX, clientY };
}

export function createMindMapRightClickState(): MindMapRightClickState {
  return {
    start: null,
    moved: false,
    pending: null,
    readyToOpen: false,
    readyAt: 0,
    lastDragEndedAt: 0,
  };
}

export function handleMindMapRightMouseDown(
  state: MindMapRightClickState,
  clientX: number,
  clientY: number
): void {
  state.start = { x: clientX, y: clientY };
  state.moved = false;
  state.pending = null;
  state.readyToOpen = false;
  state.readyAt = 0;
}

export function handleMindMapRightMouseMove(
  state: MindMapRightClickState,
  clientX: number,
  clientY: number
): boolean {
  if (!state.start) return false;
  if (!state.moved && Math.hypot(clientX - state.start.x, clientY - state.start.y) > 5) {
    state.moved = true;
    state.pending = null;
    state.readyToOpen = false;
  }
  return state.moved;
}

export function handleMindMapContextMenuEvent(
  state: MindMapRightClickState,
  clientX: number,
  clientY: number,
  targetNodeId: string | null,
  mode: 'reading' | 'editing',
  now = Date.now()
): MindMapRightClickAction {
  if (state.start) {
    if (
      state.moved ||
      Math.hypot(clientX - state.start.x, clientY - state.start.y) > 5
    ) {
      state.moved = true;
      state.pending = null;
      state.readyToOpen = false;
      return { type: 'none' };
    }
    state.pending = { clientX, clientY, targetNodeId };
    return { type: 'none' };
  }

  if (state.lastDragEndedAt > 0 && now - state.lastDragEndedAt <= 250) {
    state.lastDragEndedAt = 0;
    state.readyToOpen = false;
    return { type: 'none' };
  }

  if (state.readyToOpen && now - state.readyAt <= 300) {
    state.readyToOpen = false;
    state.readyAt = 0;
    return resolveRightClickTargetAction(clientX, clientY, targetNodeId, mode);
  }

  return resolveRightClickTargetAction(clientX, clientY, targetNodeId, mode);
}

export function handleMindMapRightMouseUp(
  state: MindMapRightClickState,
  clientX: number,
  clientY: number,
  mode: 'reading' | 'editing',
  now = Date.now()
): MindMapRightClickAction {
  const start = state.start;
  const wasMoved =
    state.moved ||
    (start !== null && Math.hypot(clientX - start.x, clientY - start.y) > 5);
  const pending = state.pending;

  state.start = null;
  state.moved = false;
  state.pending = null;

  if (wasMoved) {
    state.readyToOpen = false;
    state.readyAt = 0;
    state.lastDragEndedAt = now;
    return { type: 'none' };
  }

  if (pending) {
    state.readyToOpen = false;
    state.readyAt = 0;
    state.lastDragEndedAt = 0;
    return resolveRightClickTargetAction(
      pending.clientX,
      pending.clientY,
      pending.targetNodeId,
      mode
    );
  }

  state.readyToOpen = true;
  state.readyAt = now;
  state.lastDragEndedAt = 0;
  return { type: 'none' };
}

export function getMindMapViewportContextMenuItems(
  mode: 'reading' | 'editing',
  hasMainRoot: boolean,
  isFocusedModal: boolean
): MindMapViewportMenuItemId[] {
  if (mode === 'editing') {
    return [
      'select',
      'text',
      'shape',
      'connect',
      'image',
      'diagram',
      'mindmap',
    ];
  }
  const items: MindMapViewportMenuItemId[] = ['fit'];
  if (hasMainRoot) items.push('back-to-main');
  items.push('switch-editing');
  if (!isFocusedModal) items.push('enter-focus');
  return items;
}

export interface MindMapViewportContextMenuProps {
  mode: 'reading' | 'editing';
  x: number;
  y: number;
  innerTool: InnerToolType;
  selectedInnerShape: ShapeType;
  selectedConnectorType: EdgeRoutingType;
  menuItems: MindMapViewportMenuItemId[];
  isDark: boolean;
  hoveredSubMenuOverride?: 'shape' | 'connector' | null;
  onSelectTool: (tool: InnerToolType) => void;
  onSelectShape: (shape: ShapeType) => void;
  onSelectConnector: (routingType: EdgeRoutingType) => void;
  onAction: (actionId: 'fit' | 'back-to-main' | 'switch-editing' | 'enter-focus') => void;
  /** Editing mode only: paste the node clipboard at the menu position as a Floating node (#99). */
  onPaste?: () => void;
}

export const MindMapViewportContextMenu: React.FC<MindMapViewportContextMenuProps> = ({
  mode,
  x,
  y,
  innerTool,
  selectedInnerShape,
  selectedConnectorType,
  menuItems,
  isDark,
  hoveredSubMenuOverride,
  onSelectTool,
  onSelectShape,
  onSelectConnector,
  onAction,
  onPaste,
}) => {
  const m = useMessages();
  const [hoveredSubMenuState, setHoveredSubMenuState] = useState<'shape' | 'connector' | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hoveredSubMenu =
    hoveredSubMenuOverride !== undefined ? hoveredSubMenuOverride : hoveredSubMenuState;

  const cancelCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openSubMenu = (sub: 'shape' | 'connector') => {
    cancelCloseTimer();
    setHoveredSubMenuState(sub);
  };

  const scheduleCloseSubMenu = () => {
    cancelCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setHoveredSubMenuState(null);
    }, 120);
  };

  useEffect(() => () => cancelCloseTimer(), []);

  return (
    <div
      data-testid="mindmap-viewport-context-menu"
      data-mindmap-transient="true"
      style={{ left: x, top: y }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={`absolute z-50 w-48 py-1.5 rounded-xl border shadow-2xl text-xs ${
        mode === 'reading' ? 'max-h-[calc(100%-16px)] overflow-y-auto' : 'overflow-visible'
      } ${
        isDark
          ? 'bg-slate-900 border-slate-700 text-slate-200'
          : 'bg-white border-slate-200 text-slate-800'
      }`}
    >
      <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider opacity-60">
        {mode === 'reading' ? m.mmCanvas.readingMode : m.mmCanvas.tools}
      </div>
      {menuItems.map((itemId) => {
        if (itemId === 'select') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-tool-select"
              onMouseEnter={() => {
                cancelCloseTimer();
                setHoveredSubMenuState(null);
              }}
              onClick={() => onSelectTool('select')}
              className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                innerTool === 'select' ? 'text-cyan-400 font-semibold' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                <MousePointer2 className="w-3.5 h-3.5" />
                <span>{m.mmCanvas.select}</span>
              </span>
              {innerTool === 'select' && <span>✓</span>}
            </button>
          );
        }
        if (itemId === 'text') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-tool-text"
              onMouseEnter={() => {
                cancelCloseTimer();
                setHoveredSubMenuState(null);
              }}
              onClick={() => onSelectTool('text')}
              className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                innerTool === 'text' ? 'text-cyan-400 font-semibold' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                <Type className="w-3.5 h-3.5" />
                <span>{m.mmCanvas.text}</span>
              </span>
              {innerTool === 'text' && <span>✓</span>}
            </button>
          );
        }
        if (itemId === 'shape') {
          return (
            <div
              key={itemId}
              className="relative"
              onMouseEnter={() => openSubMenu('shape')}
              onMouseLeave={scheduleCloseSubMenu}
            >
              <button
                type="button"
                data-testid="mindmap-vp-ctx-tool-shape"
                onClick={() => onSelectTool('shape')}
                className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                  innerTool === 'shape' ? 'text-cyan-400 font-semibold' : ''
                }`}
              >
                <span className="flex items-center gap-2">
                  <Square className="w-3.5 h-3.5" />
                  <span>{m.mmCanvas.shape}</span>
                </span>
                <span className="flex items-center gap-1">
                  {innerTool === 'shape' && <span>✓</span>}
                  <ChevronRight className="w-3 h-3 opacity-60" />
                </span>
              </button>
              {hoveredSubMenu === 'shape' && (
                <div
                  data-testid="mindmap-vp-ctx-shape-submenu"
                  data-mindmap-transient="true"
                  onMouseEnter={() => openSubMenu('shape')}
                  onMouseLeave={scheduleCloseSubMenu}
                  className="absolute left-full top-0 pl-1 z-50"
                >
                  <div
                    className={`p-1.5 w-36 rounded-xl border shadow-2xl grid grid-cols-2 gap-1 ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-200'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    {MINDMAP_SHAPE_OPTIONS.map((opt) => (
                      <button
                        key={opt.shape}
                        type="button"
                        data-testid={`mindmap-vp-ctx-shape-option-${opt.shape}`}
                        onClick={() => onSelectShape(opt.shape)}
                        className={`px-1.5 py-1 rounded text-[10px] text-left cursor-pointer ${
                          selectedInnerShape === opt.shape
                            ? 'bg-cyan-500/20 text-cyan-400 font-semibold'
                            : 'hover:bg-cyan-500/15'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        }
        if (itemId === 'connect') {
          return (
            <div
              key={itemId}
              className="relative"
              onMouseEnter={() => openSubMenu('connector')}
              onMouseLeave={scheduleCloseSubMenu}
            >
              <button
                type="button"
                data-testid="mindmap-vp-ctx-tool-connect"
                onClick={() => onSelectTool('connect')}
                className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                  innerTool === 'connect' ? 'text-cyan-400 font-semibold' : ''
                }`}
              >
                <span className="flex items-center gap-2">
                  <Spline className="w-3.5 h-3.5" />
                  <span>{m.mmCanvas.connector}</span>
                </span>
                <span className="flex items-center gap-1">
                  {innerTool === 'connect' && <span>✓</span>}
                  <ChevronRight className="w-3 h-3 opacity-60" />
                </span>
              </button>
              {hoveredSubMenu === 'connector' && (
                <div
                  data-testid="mindmap-vp-ctx-connector-submenu"
                  data-mindmap-transient="true"
                  onMouseEnter={() => openSubMenu('connector')}
                  onMouseLeave={scheduleCloseSubMenu}
                  className="absolute left-full top-0 pl-1 z-50"
                >
                  <div
                    className={`p-1 w-32 rounded-xl border shadow-2xl flex flex-col gap-0.5 ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-200'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    {CONNECTOR_OPTIONS.map((opt) => {
                      const ConnIcon = opt.icon;
                      const active = selectedConnectorType === opt.type;
                      return (
                        <button
                          key={opt.type}
                          type="button"
                          data-testid={`mindmap-vp-ctx-connector-option-${opt.type}`}
                          onClick={() => onSelectConnector(opt.type)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] flex items-center justify-between cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-cyan-500/20 text-cyan-400 font-semibold'
                              : 'hover:bg-cyan-500/15'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <ConnIcon className="w-3.5 h-3.5" />
                            <span>{opt.label}</span>
                          </span>
                          {active && <span>✓</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        }
        if (itemId === 'image') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-tool-image"
              onMouseEnter={() => {
                cancelCloseTimer();
                setHoveredSubMenuState(null);
              }}
              onClick={() => onSelectTool('image')}
              className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                innerTool === 'image' ? 'text-cyan-400 font-semibold' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{m.mmCanvas.image}</span>
              </span>
              {innerTool === 'image' && <span>✓</span>}
            </button>
          );
        }
        if (itemId === 'diagram') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-tool-diagram"
              onMouseEnter={() => {
                cancelCloseTimer();
                setHoveredSubMenuState(null);
              }}
              onClick={() => onSelectTool('diagram')}
              className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                innerTool === 'diagram' ? 'text-cyan-400 font-semibold' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                <Workflow className="w-3.5 h-3.5" />
                <span>{m.mmCanvas.diagram}</span>
              </span>
              {innerTool === 'diagram' && <span>✓</span>}
            </button>
          );
        }
        if (itemId === 'mindmap') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-tool-mindmap"
              onMouseEnter={() => {
                cancelCloseTimer();
                setHoveredSubMenuState(null);
              }}
              onClick={() => onSelectTool('mindmap')}
              className={`w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                innerTool === 'mindmap' ? 'text-cyan-400 font-semibold' : ''
              }`}
            >
              <span className="flex items-center gap-2">
                <RadialMindMapIcon className="w-3.5 h-3.5" />
                <span>{m.mmCanvas.mindmap}</span>
              </span>
              {innerTool === 'mindmap' && <span>✓</span>}
            </button>
          );
        }
        if (itemId === 'fit') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-fit"
              onClick={() => onAction('fit')}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-cyan-500/15 cursor-pointer"
            >
              <Scan className="w-3.5 h-3.5" />
              <span>{m.mmCanvas.fit}</span>
            </button>
          );
        }
        if (itemId === 'back-to-main') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-back-to-main"
              onClick={() => onAction('back-to-main')}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-cyan-500/15 cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{m.mmCanvas.backToMain}</span>
            </button>
          );
        }
        if (itemId === 'switch-editing') {
          return (
            <button
              key={itemId}
              type="button"
              data-testid="mindmap-vp-ctx-switch-editing"
              onClick={() => onAction('switch-editing')}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-cyan-400 hover:bg-cyan-500/15 cursor-pointer font-medium"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{m.mmCanvas.toEditing}</span>
            </button>
          );
        }
        return (
          <button
            key={itemId}
            type="button"
            data-testid="mindmap-vp-ctx-enter-focus"
            onClick={() => onAction('enter-focus')}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-indigo-400 hover:bg-indigo-500/15 cursor-pointer font-medium"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{m.mmCanvas.enterFocus}</span>
          </button>
        );
      })}
      {mode === 'editing' && onPaste && (
        <button
          type="button"
          data-testid="mindmap-vp-ctx-paste"
          onMouseEnter={() => {
            cancelCloseTimer();
            setHoveredSubMenuState(null);
          }}
          onClick={onPaste}
          className="w-full px-3 py-1.5 text-left flex items-center justify-between border-t border-slate-500/20 hover:bg-cyan-500/15 cursor-pointer"
        >
          <span>{getClipboardAction('paste').label}</span>
          <kbd className="text-[10px] opacity-60">{getClipboardAction('paste').shortcut}</kbd>
        </button>
      )}
    </div>
  );
};

export function resolveMindMapToolbarNodeAction(
  doc: MindMapDocument,
  selectedInnerNodeIds: ReadonlySet<string>,
  tool: 'text' | 'shape' | 'image' | 'diagram' | 'mindmap',
  shapeType?: ShapeType
):
  | {
      mode: 'add-child';
      parentId: string;
      type: 'text' | 'shape' | 'image';
      shapeType?: ShapeType;
    }
  | {
      mode: 'arm-tool';
      tool: InnerToolType;
      shapeType?: ShapeType;
    } {
  if (
    (tool === 'text' || tool === 'shape' || tool === 'image') &&
    selectedInnerNodeIds.size === 1
  ) {
    const parentId = Array.from(selectedInnerNodeIds)[0];
    const parent = doc.nodes.find((n) => n.id === parentId);
    if (parent && parent.type !== 'diagram' && parent.type !== 'mindmap') {
      return shapeType !== undefined
        ? { mode: 'add-child', parentId, type: tool, shapeType }
        : { mode: 'add-child', parentId, type: tool };
    }
  }
  return shapeType !== undefined
    ? { mode: 'arm-tool', tool, shapeType }
    : { mode: 'arm-tool', tool };
}

export function resolveNearestNodePortSide(
  source: {
    position: Point;
    width?: number;
    height?: number;
    measured?: { width?: number; height?: number };
  },
  targetCenter: Point
): 'top' | 'right' | 'bottom' | 'left' {
  const w = source.width ?? source.measured?.width ?? 156;
  const h = source.height ?? source.measured?.height ?? 48;
  const cx = source.position.x + w / 2;
  const cy = source.position.y + h / 2;
  const nx = (targetCenter.x - cx) / Math.max(1, w / 2);
  const ny = (targetCenter.y - cy) / Math.max(1, h / 2);
  if (Math.abs(nx) >= Math.abs(ny)) {
    return nx >= 0 ? 'right' : 'left';
  }
  return ny >= 0 ? 'bottom' : 'top';
}

export function resolveMindMapBackgroundLeftMouseAction(
  mode: 'reading' | 'editing',
  innerTool: InnerToolType
): 'pan' | 'marquee' | 'spawn-tool' {
  if (mode === 'reading') return 'pan';
  if (innerTool !== 'select' && innerTool !== 'connect') return 'spawn-tool';
  return 'marquee';
}

export function shouldMindMapViewportSyncInlineEdit(
  isFocusedModal: boolean,
  focusedMindMapId: string | null
): boolean {
  return isFocusedModal || !focusedMindMapId;
}

/**
 * Computes the screen-space position (relative to the MindMap viewport container)
 * for the inner Floating Action Bar so it sits centered right above the selected
 * node / multi-selection bounding box (topmost selected node), clamped to stay visible.
 */
export function computeMindMapActionBarPosition(
  anchor: { worldX: number; worldY: number },
  viewport: { x: number; y: number; zoom: number },
  containerSize: { width: number; height: number }
): { left: number; top: number } {
  const screenX = anchor.worldX * viewport.zoom + viewport.x;
  const screenY = anchor.worldY * viewport.zoom + viewport.y;
  const maxLeft = Math.max(120, containerSize.width - 120);
  const left = Math.min(Math.max(120, screenX), maxLeft);
  const maxTop = Math.max(8, containerSize.height - 48);
  const top = Math.min(Math.max(8, screenY - 46), maxTop);
  return { left, top };
}

/**
 * Builds an inner-node data patch from a TextStylePalette change, clamping fontSize
 * and recording `'color'` in `mindMapStyleOverrides` so theme switches preserve custom text color.
 */
export function buildMindMapInnerTextStylePatch(
  existingOverrides: string[] | undefined,
  patch: Partial<NodeStyle>
): Partial<NeuroNodeData> {
  const next: Partial<NeuroNodeData> = { ...patch };
  if (patch.fontSize !== undefined) {
    next.fontSize = clampFontSize(patch.fontSize, 14);
  }
  if (patch.color !== undefined) {
    next.mindMapStyleOverrides = Array.from(
      new Set([...(existingOverrides || []), 'color'])
    );
  }
  return next;
}

export interface MindMapViewportCanvasProps {
  mindmapPath: string[];
  doc: MindMapDocument;
  frameWidth: number;
  frameHeight: number;
  isDark: boolean;
  isFocusedModal?: boolean;
  isOuterSelected?: boolean;
  activeSelection?: ActiveMindMapSelection | null;
  onRequestFocusMindMap?: (path: string[]) => void;
  className?: string;
  children?: React.ReactNode;
}

export const MindMapViewportCanvas: React.FC<MindMapViewportCanvasProps> = ({
  mindmapPath,
  doc,
  frameWidth,
  frameHeight,
  isDark,
  isFocusedModal = false,
  isOuterSelected = false,
  activeSelection: activeSelectionProp,
  onRequestFocusMindMap,
  className = '',
  children,
}) => {
  const m = useMessages();
  const viewportRef = useRef<HTMLDivElement>(null);
  const scaleProbeRef = useRef<HTMLDivElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);

  const projectId = useProjectStore((s) => s.project.id);
  const pageToolMode = useProjectStore((s) => s.toolMode);
  const setMindMapViewport = useProjectStore((s) => s.setMindMapViewport);
  const setMindMapMode = useProjectStore((s) => s.setMindMapMode);
  const focusMainRootInMindMap = useProjectStore((s) => s.focusMainRootInMindMap);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const setSelectedEdges = useProjectStore((s) => s.setSelectedEdges);
  const storeActiveMindMapSelection = useProjectStore((s) => s.activeMindMapSelection);
  const activeMindMapSelection =
    activeSelectionProp !== undefined ? activeSelectionProp : storeActiveMindMapSelection;
  const setActiveMindMapSelection = useProjectStore((s) => s.setActiveMindMapSelection);
  const setFocusedNestedDiagramTarget = useProjectStore(
    (s) => s.setFocusedNestedDiagramTarget
  );
  const setFocusedMindMapId = useProjectStore((s) => s.setFocusedMindMapId);
  const focusedMindMapId = useProjectStore((s) => s.focusedMindMapId);
  const allowInlineEditHere = shouldMindMapViewportSyncInlineEdit(
    isFocusedModal,
    focusedMindMapId
  );
  const addMindMapInnerNode = useProjectStore((s) => s.addMindMapInnerNode);
  const addMindMapConnector = useProjectStore((s) => s.addMindMapConnector);
  const addMindMapChild = useProjectStore((s) => s.addMindMapChild);
  const addMindMapSibling = useProjectStore((s) => s.addMindMapSibling);
  const setMindMapAutoLayout = useProjectStore((s) => s.setMindMapAutoLayout);
  const setMindMapNodeLayout = useProjectStore((s) => s.setMindMapNodeLayout);
  const toggleMindMapNodeCollapse = useProjectStore((s) => s.toggleMindMapNodeCollapse);
  const commitMindMapNodeDragDrop = useProjectStore((s) => s.commitMindMapNodeDragDrop);
  const commitMindMapGroupDragDrop = useProjectStore((s) => s.commitMindMapGroupDragDrop);
  const setMindMapMainRoot = useProjectStore((s) => s.setMindMapMainRoot);
  const addMindMapSummary = useProjectStore((s) => s.addMindMapSummary);
  const assignNodeToMindMapSummary = useProjectStore((s) => s.assignNodeToMindMapSummary);
  const addMindMapBoundary = useProjectStore((s) => s.addMindMapBoundary);
  const updateMindMapBoundary = useProjectStore((s) => s.updateMindMapBoundary);
  const updateMindMapSummarySpan = useProjectStore((s) => s.updateMindMapSummarySpan);
  const updateMindMapBoundarySpan = useProjectStore((s) => s.updateMindMapBoundarySpan);
  const updateMindMapInnerNode = useProjectStore((s) => s.updateMindMapInnerNode);
  const alignMindMapNodes = useProjectStore((s) => s.alignMindMapNodes);
  const updateMindMapInnerEdge = useProjectStore((s) => s.updateMindMapInnerEdge);
  const deleteMindMapSelection = useProjectStore((s) => s.deleteMindMapSelection);
  const setToolFeedback = useProjectStore((s) => s.setToolFeedback);
  const defaultEdgeRoutingType = useProjectStore((s) => s.defaultEdgeRoutingType || 'smoothstep');
  const setDefaultEdgeRoutingType = useProjectStore((s) => s.setDefaultEdgeRoutingType);

  const [isPanning, setIsPanning] = useState(false);
  const [innerTool, setInnerTool] = useState<InnerToolType>('select');
  const [selectedInnerShape, setSelectedInnerShape] = useState<ShapeType>('rounded');
  const [selectedConnectorType, setSelectedConnectorType] = useState<EdgeRoutingType>(
    defaultEdgeRoutingType
  );
  useEffect(() => {
    setSelectedConnectorType(defaultEdgeRoutingType);
  }, [defaultEdgeRoutingType]);
  const [showShapeMenu, setShowShapeMenu] = useState(false);
  const [showConnectorMenu, setShowConnectorMenu] = useState(false);
  const [showInnerShapePicker, setShowInnerShapePicker] = useState(false);
  const [showInnerTextStyleMenu, setShowInnerTextStyleMenu] = useState(false);
  const [showInnerAlignMenu, setShowInnerAlignMenu] = useState(false);
  const [showBoundaryTitleStyleMenu, setShowBoundaryTitleStyleMenu] = useState(false);
  const [replaceImageTargetId, setReplaceImageTargetId] = useState<string | null>(null);
  const [replaceUrlNodeId, setReplaceUrlNodeId] = useState<string | null>(null);
  const [replaceUrlDraft, setReplaceUrlDraft] = useState('');
  const [connectorSourceId, setConnectorSourceId] = useState<string | null>(null);
  const [connectorSourceHandle, setConnectorSourceHandle] = useState<MindMapPortSide | null>(null);
  const [connectorCursorWorld, setConnectorCursorWorld] = useState<Point | null>(null);
  const [connectorPreviewTarget, setConnectorPreviewTarget] = useState<{
    nodeId: string;
    side?: MindMapPortSide;
  } | null>(null);
  const [editingInnerId, setEditingInnerId] = useState<string | null>(null);
  const [editingInnerDraft, setEditingInnerDraft] = useState('');
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);
  const [editingEdgeDraft, setEditingEdgeDraft] = useState('');
  const [editingBoundaryId, setEditingBoundaryId] = useState<string | null>(null);
  const [editingBoundaryDraft, setEditingBoundaryDraft] = useState('');
  const [spanDragPreview, setSpanDragPreview] = useState<{
    kind: 'summary' | 'boundary';
    id: string;
    rect: { x: number; y: number; width: number; height: number };
  } | null>(null);
  const [dragVisualState, setDragVisualState] = useState<{
    draggedNodeId: string;
    offsets: Map<string, Point>;
    preview: MindMapDragPreview;
    proposedPosition: Point;
    /** #110: a multi-selection dragged as a group; `preview` is the same structural preview as a single drag. */
    groupDelta?: { ids: string[]; dx: number; dy: number };
  } | null>(null);
  /** Screen position of the last right-click (a MindMap menu pastes at the point it was opened). */
  const lastMenuClientRef = useRef<{ x: number; y: number } | null>(null);
  const [nodeContextMenu, setNodeContextMenu] = useState<{
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);
  const [viewportContextMenu, setViewportContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const innerEditInputRef = useRef<HTMLInputElement>(null);
  const isComposingRef = useRef(false);

  const pathKey = mindmapPath.join('::');
  const currentMindMapId = mindmapPath[mindmapPath.length - 1];
  const innerToolRef = useRef<InnerToolType>(innerTool);
  innerToolRef.current = innerTool;
  const selectedConnectorTypeRef = useRef<EdgeRoutingType>(selectedConnectorType);
  selectedConnectorTypeRef.current = selectedConnectorType;

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent | MouseEvent) => {
      lastMindMapPointerPos = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('mousemove', handlePointerMove, { passive: true });
    const handleToolDetail = (detail?: { mindmapId?: string; tool?: InnerToolType }) => {
      if (!allowInlineEditHere || doc.mode !== 'editing') return;
      if (detail?.mindmapId === currentMindMapId && detail.tool) {
        const next = applyMindMapToolShortcut(
          { tool: innerToolRef.current, connectorType: selectedConnectorTypeRef.current },
          detail.tool
        );
        innerToolRef.current = next.tool;
        setInnerTool(next.tool);
        setConnectorSourceId(null);
        setConnectorCursorWorld(null);
        setShowShapeMenu(false);
        setShowConnectorMenu(false);
        if (next.cycledConnectorType) {
          selectedConnectorTypeRef.current = next.cycledConnectorType;
          setSelectedConnectorType(next.cycledConnectorType);
          setDefaultEdgeRoutingType(next.cycledConnectorType);
          setToolFeedback({
            message: messages().app.connectorSwitched(next.feedbackLabel ?? ''),
            routingType: next.cycledConnectorType,
            timestamp: Date.now(),
            ...(lastMindMapPointerPos
              ? { x: lastMindMapPointerPos.x, y: lastMindMapPointerPos.y }
              : {}),
          });
        }
      }
    };
    const unsubscribeTool = subscribeMindMapTool(handleToolDetail);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('mousemove', handlePointerMove);
      unsubscribeTool();
    };
  }, [allowInlineEditHere, doc.mode, currentMindMapId, setToolFeedback, setDefaultEdgeRoutingType]);

  // Sync keyboard-triggered inline edit (Space append / F2 / Type-to-Edit) into inner input
  // Only the active Focus Modal instance may mount the inline input when Focus Mode is open,
  // preventing the hidden Page instance underneath from stealing focus & firing onBlur.
  useEffect(() => {
    if (!allowInlineEditHere) {
      if (editingInnerId) {
        setEditingInnerId(null);
      }
      return;
    }
    if (
      !activeMindMapSelection ||
      activeMindMapSelection.mindmapPath.join('::') !== pathKey
    ) {
      return;
    }
    const targetEditId = activeMindMapSelection.editingItemId;
    if (targetEditId) {
      const targetNode = doc.nodes.find((n) => n.id === targetEditId);
      if (targetNode && targetNode.type !== 'diagram' && targetNode.type !== 'mindmap' && targetNode.type !== 'image') {
        if (editingInnerId !== targetEditId) {
          const baseText = targetNode.data.label || '';
          const initVal = activeMindMapSelection.editingInitialValue;
          setEditingInnerId(targetEditId);
          if (!isComposingRef.current) {
            setEditingInnerDraft(
              initVal === ' '
                ? baseText + ' '
                : typeof initVal === 'string'
                ? initVal
                : baseText
            );
          }
          setTimeout(() => {
            const el = innerEditInputRef.current;
            if (el && !isComposingRef.current) {
              if (document.activeElement !== el) {
                el.focus({ preventScroll: true });
              }
              if (typeof initVal === 'string') {
                const len = el.value.length;
                el.setSelectionRange(len, len);
              } else {
                el.select();
              }
            }
          }, 0);
        }
      }
    } else if (editingInnerId && !activeMindMapSelection.editingItemId) {
      setEditingInnerId(null);
    } else if (
      doc.mode !== 'reading' &&
      !editingInnerId &&
      activeMindMapSelection.nodeIds.length === 1
    ) {
      // Keep an invisible IME proxy <input> focused on single-selected node so OS Pinyin/IME
      // never loses the first keystroke before React mounts the editor.
      setTimeout(() => {
        const el = innerEditInputRef.current;
        if (!el || document.activeElement === el) return;
        const active = document.activeElement as HTMLElement | null;
        const activeTag = active?.tagName?.toLowerCase();
        const isOtherEditable =
          Boolean(active) &&
          active?.getAttribute?.('data-mindmap-ime-proxy') !== 'true' &&
          (activeTag === 'input' ||
            activeTag === 'textarea' ||
            activeTag === 'select' ||
            active?.isContentEditable ||
            Boolean(active?.closest?.('.cm-editor')));
        if (!isOtherEditable) {
          el.focus({ preventScroll: true });
        }
      }, 0);
    }
  }, [activeMindMapSelection, pathKey, doc.nodes, doc.mode, editingInnerId, allowInlineEditHere]);
  const latestRef = useRef({
    doc,
    mindmapPath,
    frameWidth,
    frameHeight,
    isFocusedModal,
    innerTool,
    selectedInnerShape,
  });
  latestRef.current = {
    doc,
    mindmapPath,
    frameWidth,
    frameHeight,
    isFocusedModal,
    innerTool,
    selectedInnerShape,
  };

  // Node copy / paste (#99): lets paste turn the mouse position into this MindMap's world coordinates
  useEffect(
    () =>
      registerClipboardSurface(clipboardSurfaceKey({ kind: 'mindmap', path: mindmapPath }), {
        element: () => viewportRef.current,
        toWorld: (x, y) => {
          const rect = viewportRef.current?.getBoundingClientRect();
          if (!rect) return null;
          const cur = latestRef.current;
          return clientPointToMindMapWorld(x, y, rect, cur.frameWidth, cur.frameHeight, cur.doc.viewport);
        },
      }),
    [pathKey]
  );

  // Dismiss transient MindMap popovers/menus on Focus Modal Escape or external dismissal event
  useEffect(() => {
    const onDismiss = () => {
      setNodeContextMenu(null);
      setViewportContextMenu(null);
      setMarqueeRect(null);
      setShowShapeMenu(false);
      setShowConnectorMenu(false);
      setShowInnerShapePicker(false);
      setConnectorSourceId(null);
      setConnectorSourceHandle(null);
      setConnectorCursorWorld(null);
      setConnectorPreviewTarget(null);
      setReplaceUrlNodeId(null);
      setEditingEdgeId(null);
      setEditingBoundaryId(null);
    };
    window.addEventListener('creative-neuro:mindmap-dismiss-transient', onDismiss);
    return () => {
      window.removeEventListener('creative-neuro:mindmap-dismiss-transient', onDismiss);
    };
  }, []);

  // Pressing ESC while an armed connector source is active cancels the source selection but stays in Connector tool
  useEffect(() => {
    if (innerTool !== 'connect' || !connectorSourceId) return;
    const onEscapeArmedConnector = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setConnectorSourceId(null);
      setConnectorSourceHandle(null);
      setConnectorCursorWorld(null);
      setConnectorPreviewTarget(null);
    };
    window.addEventListener('keydown', onEscapeArmedConnector, { capture: true });
    return () => {
      window.removeEventListener('keydown', onEscapeArmedConnector, { capture: true });
    };
  }, [innerTool, connectorSourceId]);

  const hasOpenContextMenu = Boolean(nodeContextMenu || viewportContextMenu);
  useEffect(() => {
    if (!hasOpenContextMenu) return;
    const handleOutsideMouseDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (
        target?.closest(
          '[data-testid="mindmap-node-context-menu"], [data-testid="mindmap-viewport-context-menu"]'
        )
      ) {
        return;
      }
      setNodeContextMenu(null);
      setViewportContextMenu(null);
    };
    window.addEventListener('mousedown', handleOutsideMouseDown, true);
    return () => {
      window.removeEventListener('mousedown', handleOutsideMouseDown, true);
    };
  }, [hasOpenContextMenu]);

  // Native non-passive wheel listener on this MindMap viewport (bottom-up priority)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const guard = createWheelGestureGuard();

    const handleWheel = (e: WheelEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const closestMindMapEl = targetEl?.closest?.('[data-mindmap-viewport="true"]') ?? el;
      const owner = sharedWheelGestureOwner.resolve(e, closestMindMapEl, e.clientX, e.clientY);
      if (owner !== el) {
        return;
      }

      const {
        doc: curDoc,
        mindmapPath: curPath,
        frameWidth: fw,
        frameHeight: fh,
        isFocusedModal: focused,
      } = latestRef.current;

      const isDraggingOrPanning = e.buttons !== 0 || panStateRef.current !== null;
      const guardResult = guard.evaluate({
        buttons: e.buttons,
        isDraggingOrPanning,
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
      });

      if ((e.ctrlKey || e.metaKey) && !guardResult.allowPinchZoom) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (isDraggingOrPanning) {
        return;
      }

      const isZoomGesture = guardResult.allowPinchZoom || guardResult.allowSideWheelZoom;

      const overflow = hasMindMapContentOverflow(curDoc.nodes, curDoc.viewport, fw, fh);
      const isPannedOrZoomed =
        Math.abs(curDoc.viewport.zoom - 1) > 0.001 ||
        Math.abs(curDoc.viewport.x) > 0.5 ||
        Math.abs(curDoc.viewport.y) > 0.5;

      const shouldHandleScroll =
        overflow || focused || curDoc.mode === 'reading' || isPannedOrZoomed;

      if (!isZoomGesture && !shouldHandleScroll) {
        return;
      }

      reportWheelConsumer(e, 'canvas');
      e.preventDefault();
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      const scaleX = fw > 0 && rect.width > 0 ? rect.width / fw : 1;
      const scaleY = fh > 0 && rect.height > 0 ? rect.height / fh : 1;
      const pointerX = (e.clientX - rect.left) / (scaleX || 1);
      const pointerY = (e.clientY - rect.top) / (scaleY || 1);

      const nextViewport = computeMindMapWheelViewport(curDoc.viewport, {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
        pointerX,
        pointerY,
        allowSideWheelZoom: guardResult.allowSideWheelZoom,
      });

      setMindMapViewport(curPath, nextViewport);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [setMindMapViewport]);

  const getCumulativeContainerScale = (): number => {
    const vpEl = viewportRef.current;
    const fw = latestRef.current.frameWidth;
    if (vpEl && fw > 0) {
      const r = vpEl.getBoundingClientRect();
      if (r.width > 0) return r.width / fw;
    }
    const probe = scaleProbeRef.current?.getBoundingClientRect();
    if (probe && probe.width > 0) {
      const z = latestRef.current.doc.viewport.zoom || 1;
      return probe.width / (100 * z);
    }
    return 1;
  };

  const getCumulativeWorldScale = (): number => {
    const probe = scaleProbeRef.current?.getBoundingClientRect();
    if (probe && probe.width > 0) {
      return probe.width / 100;
    }
    return latestRef.current.doc.viewport.zoom || 1;
  };

  const panStateRef = useRef<{
    startClientX: number;
    startClientY: number;
    startVpX: number;
    startVpY: number;
    containerScale: number;
    moved: boolean;
    button: number;
  } | null>(null);
  const rightClickStateRef = useRef<MindMapRightClickState>(
    createMindMapRightClickState()
  );

  const selectionBelongsHere = Boolean(
    activeMindMapSelection &&
      activeMindMapSelection.mindmapPath.join('::') === pathKey
  );

  const selectedInnerNodeIds = useMemo(() => {
    if (!selectionBelongsHere || !activeMindMapSelection) return new Set<string>();
    return new Set(activeMindMapSelection.nodeIds);
  }, [selectionBelongsHere, activeMindMapSelection]);

  const selectedInnerEdgeIds = useMemo(() => {
    if (!selectionBelongsHere || !activeMindMapSelection) return new Set<string>();
    return new Set(activeMindMapSelection.edgeIds);
  }, [selectionBelongsHere, activeMindMapSelection]);

  const selectedSummaryIds = useMemo(() => {
    if (!selectionBelongsHere || !activeMindMapSelection) return new Set<string>();
    return new Set(activeMindMapSelection.summaryIds);
  }, [selectionBelongsHere, activeMindMapSelection]);

  const selectedBoundaryIds = useMemo(() => {
    if (!selectionBelongsHere || !activeMindMapSelection) return new Set<string>();
    return new Set(activeMindMapSelection.boundaryIds);
  }, [selectionBelongsHere, activeMindMapSelection]);

  const blurOuterReactFlowFocus = () => {
    if (typeof document !== 'undefined') {
      const activeEl = document.activeElement as HTMLElement | null;
      if (activeEl?.closest?.('.react-flow__node')) {
        activeEl.blur?.();
      }
    }
  };

  const selectInnerNode = (nodeId: string, multi = false) => {
    const prevIds =
      selectionBelongsHere && activeMindMapSelection
        ? activeMindMapSelection.nodeIds
        : [];
    const nextNodeIds = multi
      ? prevIds.includes(nodeId)
        ? prevIds.filter((id) => id !== nodeId)
        : [...prevIds, nodeId]
      : [nodeId];

    blurOuterReactFlowFocus();
    setActiveMindMapSelection({
      mindmapPath: [...mindmapPath],
      nodeIds: nextNodeIds,
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });
  };

  const clearInnerItemsKeepingScope = () => {
    setActiveMindMapSelection({
      mindmapPath: [...mindmapPath],
      nodeIds: [],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: null,
    });
  };

  const resolveConnectorItemBounds = (
    itemId: string
  ): { position: Point; width: number; height: number } | null => {
    const foundNode = doc.nodes.find((n) => n.id === itemId && !n.hidden);
    if (foundNode) {
      return {
        position: foundNode.position,
        width:
          foundNode.width ??
          foundNode.measured?.width ??
          (foundNode.type === 'diagram' ? 300 : foundNode.type === 'image' ? 220 : 156),
        height:
          foundNode.height ??
          foundNode.measured?.height ??
          (foundNode.type === 'diagram' ? 220 : foundNode.type === 'image' ? 160 : 48),
      };
    }
    const foundBoundary = doc.boundaries.find((b) => b.id === itemId);
    if (foundBoundary) {
      const bBounds = computeMindMapBoundaryBounds(doc, foundBoundary);
      if (bBounds) {
        return {
          position: { x: bBounds.x, y: bBounds.y },
          width: bBounds.width,
          height: bBounds.height,
        };
      }
    }
    return null;
  };

  const createMindMapConnectorWithHandles = (
    sourceId: string,
    targetId: string,
    explicitSourceHandle?: MindMapPortSide | null,
    explicitTargetHandle?: MindMapPortSide | null
  ) => {
    const srcBox = resolveConnectorItemBounds(sourceId);
    const tgtBox = resolveConnectorItemBounds(targetId);
    const sourceHandle =
      explicitSourceHandle ??
      (srcBox && tgtBox
        ? resolveNearestNodePortSide(srcBox, {
            x: tgtBox.position.x + tgtBox.width / 2,
            y: tgtBox.position.y + tgtBox.height / 2,
          })
        : undefined);
    const targetHandle =
      explicitTargetHandle ??
      (srcBox && tgtBox
        ? resolveNearestNodePortSide(tgtBox, {
            x: srcBox.position.x + srcBox.width / 2,
            y: srcBox.position.y + srcBox.height / 2,
          })
        : undefined);
    const edgeId = addMindMapConnector(mindmapPath, {
      source: sourceId,
      target: targetId,
      sourceHandle,
      targetHandle,
      routingType: selectedConnectorType,
    });
    setConnectorSourceId(null);
    setConnectorSourceHandle(null);
    setConnectorCursorWorld(null);
    setConnectorPreviewTarget(null);
    if (edgeId) {
      blurOuterReactFlowFocus();
      setActiveMindMapSelection({
        mindmapPath: [...mindmapPath],
        nodeIds: [],
        edgeIds: [edgeId],
        summaryIds: [],
        boundaryIds: [],
        editingItemId: null,
      });
    }
  };

  const handleConnectorHandleMouseDown = (
    e: React.MouseEvent,
    nodeId: string,
    side: MindMapPortSide
  ) => {
    if (doc.mode === 'reading' || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    // If a source was already armed by clicking, clicking any target '+' handle (including self) completes it immediately
    if (connectorSourceId) {
      createMindMapConnectorWithHandles(
        connectorSourceId,
        nodeId,
        connectorSourceHandle,
        side
      );
      return;
    }

    setConnectorSourceId(nodeId);
    setConnectorSourceHandle(side);

    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    const resolveConnectorTargetAtPoint = (
      clientX: number,
      clientY: number,
      sourceNodeId: string
    ): { nodeId: string; side?: MindMapPortSide } | null => {
      const hitEl =
        typeof document !== 'undefined'
          ? (document.elementFromPoint(clientX, clientY) as HTMLElement | null)
          : null;
      const handleEl = hitEl?.closest?.('[data-mm-conn-handle-node]') as HTMLElement | null;
      const hitNodeId = handleEl?.dataset?.mmConnHandleNode;
      const hitSide = handleEl?.dataset?.mmConnHandleSide as MindMapPortSide | undefined;
      if (hitNodeId) {
        return { nodeId: hitNodeId, side: hitSide };
      }
      const nodeEl = hitEl?.closest?.('[data-testid^="mindmap-inner-node-"]') as HTMLElement | null;
      const testId = nodeEl?.getAttribute('data-testid') || '';
      const targetNodeId = testId.startsWith('mindmap-inner-node-')
        ? testId.slice('mindmap-inner-node-'.length)
        : null;
      if (targetNodeId && targetNodeId !== sourceNodeId) {
        return { nodeId: targetNodeId };
      }
      return null;
    };

    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 4) {
        moved = true;
      }
      if (!moved) return;
      const rect = viewportRef.current?.getBoundingClientRect();
      if (rect) {
        setConnectorCursorWorld(
          clientPointToMindMapWorld(
            ev.clientX,
            ev.clientY,
            rect,
            frameWidth,
            frameHeight,
            latestRef.current.doc.viewport
          )
        );
      }
      setConnectorPreviewTarget(resolveConnectorTargetAtPoint(ev.clientX, ev.clientY, nodeId));
    };

    const onUp = (ev: MouseEvent) => {
      cleanup();
      if (!moved) {
        // Click-to-arm on this specific handle; user can move & click target node or handle next
        return;
      }
      const resolved = resolveConnectorTargetAtPoint(ev.clientX, ev.clientY, nodeId);
      if (resolved) {
        createMindMapConnectorWithHandles(nodeId, resolved.nodeId, side, resolved.side ?? null);
        return;
      }
      setConnectorSourceId(null);
      setConnectorSourceHandle(null);
      setConnectorCursorWorld(null);
      setConnectorPreviewTarget(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const renderConnectorHandles = (nodeId: string) => {
    if (doc.mode !== 'editing' || innerTool !== 'connect') return null;
    const sides: { side: MindMapPortSide; posClass: string }[] = [
      { side: 'top', posClass: 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2' },
      { side: 'right', posClass: 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2' },
      { side: 'bottom', posClass: 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2' },
      { side: 'left', posClass: 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2' },
    ];
    return sides.map(({ side, posClass }) => {
      const isArmed = connectorSourceId === nodeId && connectorSourceHandle === side;
      return (
        <button
          key={side}
          type="button"
          data-testid={`mindmap-conn-handle-${nodeId}-${side}`}
          data-mm-conn-handle-node={nodeId}
          data-mm-conn-handle-side={side}
          title={m.mmCanvas.connectFrom(side)}
          onMouseDown={(e) => handleConnectorHandleMouseDown(e, nodeId, side)}
          onClick={(e) => e.stopPropagation()}
          className={`absolute ${posClass} z-30 w-5 h-5 rounded-full border shadow-md flex items-center justify-center cursor-crosshair transition-all ${
            isArmed
              ? 'opacity-100 bg-cyan-500 text-slate-950 border-white scale-110'
              : 'opacity-0 group-hover/mmnode:opacity-100 bg-white/95 dark:bg-slate-800/95 text-indigo-500 dark:text-cyan-400 border-indigo-400/70 hover:bg-cyan-500 hover:text-slate-950 hover:scale-110'
          }`}
        >
          <Plus className="w-3 h-3 pointer-events-none" />
        </button>
      );
    });
  };

  const executeToolbarNodeTool = (
    tool: 'text' | 'shape' | 'image' | 'diagram' | 'mindmap',
    shapeOverride?: ShapeType
  ) => {
    const action = resolveMindMapToolbarNodeAction(
      doc,
      selectedInnerNodeIds,
      tool,
      shapeOverride ?? selectedInnerShape
    );
    setConnectorSourceId(null);
    setConnectorCursorWorld(null);
    setShowConnectorMenu(false);
    if (action.mode === 'add-child') {
      const childId = addMindMapChild(mindmapPath, action.parentId, {
        type: action.type,
        shapeType: action.shapeType,
      });
      if (childId) selectInnerNode(childId);
      setInnerTool('select');
      setShowShapeMenu(false);
      return;
    }
    setInnerTool(action.tool);
    if (tool !== 'shape') {
      setShowShapeMenu(false);
    }
  };

  const spawnToolObjectAtWorld = (tool: InnerToolType, worldPos: { x: number; y: number }) => {
    let newId: string | null = null;
    if (tool === 'text') {
      newId = addMindMapInnerNode(mindmapPath, {
        type: 'text',
        position: { x: worldPos.x - 85, y: worldPos.y - 22 },
        label: messages().mmCanvas.typeText,
      });
    } else if (tool === 'shape') {
      newId = addMindMapInnerNode(mindmapPath, {
        type: 'shape',
        shapeType: selectedInnerShape,
        position: { x: worldPos.x - 78, y: worldPos.y - 24 },
        label: messages().mmCanvas.shapeNode,
      });
    } else if (tool === 'image') {
      newId = addMindMapInnerNode(mindmapPath, {
        type: 'image',
        position: { x: Math.round(worldPos.x - 110), y: Math.round(worldPos.y - 80) },
        width: 220,
        height: 160,
        label: messages().mmCanvas.image,
      });
    } else if (tool === 'diagram') {
      newId = addMindMapInnerNode(mindmapPath, {
        type: 'diagram',
        position: { x: worldPos.x - 150, y: worldPos.y - 110 },
        label: messages().mmCanvas.nestedDiagram,
      });
    } else if (tool === 'mindmap') {
      newId = addMindMapInnerNode(mindmapPath, {
        type: 'mindmap',
        position: { x: worldPos.x - 190, y: worldPos.y - 130 },
        label: messages().mmCanvas.nestedMindMap,
      });
    }
    if (newId) {
      selectInnerNode(newId);
    }
    setInnerTool('select');
    setShowShapeMenu(false);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const isReading = doc.mode === 'reading';
    const isRightOrMiddle = e.button === 2 || e.button === 1;
    const targetTestId = (e.target as HTMLElement)?.getAttribute?.('data-testid') || '';
    const isBackgroundTarget =
      e.target === viewportRef.current ||
      (e.target as HTMLElement)?.dataset?.mindmapWorld === 'true';
    const isBoundaryInteriorTarget = targetTestId.startsWith('mindmap-boundary-');
    const isMarqueeSurface = isBackgroundTarget || isBoundaryInteriorTarget;

    if (e.button === 0 && isMarqueeSurface) {
      const leftAction = resolveMindMapBackgroundLeftMouseAction(doc.mode, innerTool);
      if (leftAction === 'spawn-tool') {
        e.stopPropagation();
        const rect = viewportRef.current?.getBoundingClientRect();
        if (rect) {
          const worldPos = clientPointToMindMapWorld(
            e.clientX,
            e.clientY,
            rect,
            frameWidth,
            frameHeight,
            doc.viewport
          );
          spawnToolObjectAtWorld(innerTool, worldPos);
        }
        return;
      }

      if (leftAction === 'marquee') {
        e.stopPropagation();
        setNodeContextMenu(null);
        setViewportContextMenu(null);
        setShowShapeMenu(false);
        setShowConnectorMenu(false);
        setShowInnerShapePicker(false);
        setReplaceUrlNodeId(null);

        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const isAdditive = e.shiftKey;
        const initialNodeIds =
          isAdditive && selectionBelongsHere && activeMindMapSelection
            ? [...activeMindMapSelection.nodeIds]
            : [];
        const initialEdgeIds =
          isAdditive && selectionBelongsHere && activeMindMapSelection
            ? [...activeMindMapSelection.edgeIds]
            : [];
        const initialSummaryIds =
          isAdditive && selectionBelongsHere && activeMindMapSelection
            ? [...activeMindMapSelection.summaryIds]
            : [];
        const initialBoundaryIds =
          isAdditive && selectionBelongsHere && activeMindMapSelection
            ? [...activeMindMapSelection.boundaryIds]
            : [];

        let moved = false;
        let cancelled = false;
        let lastNodeIds = initialNodeIds;
        let lastEdgeIds = initialEdgeIds;

        const cleanupMarqueeListeners = () => {
          window.removeEventListener('mousemove', onMarqueeMove);
          window.removeEventListener('mouseup', onMarqueeUp);
          window.removeEventListener('keydown', onMarqueeKeyDown, true);
          window.removeEventListener(
            'creative-neuro:mindmap-dismiss-transient',
            onMarqueeDismiss
          );
        };

        const cancelMarquee = () => {
          if (cancelled) return;
          cancelled = true;
          setMarqueeRect(null);
          cleanupMarqueeListeners();
          if (
            initialNodeIds.length > 0 ||
            initialEdgeIds.length > 0 ||
            initialSummaryIds.length > 0 ||
            initialBoundaryIds.length > 0
          ) {
            setActiveMindMapSelection({
              mindmapPath: [...latestRef.current.mindmapPath],
              nodeIds: initialNodeIds,
              edgeIds: initialEdgeIds,
              summaryIds: initialSummaryIds,
              boundaryIds: initialBoundaryIds,
              editingItemId: null,
            });
          } else {
            clearInnerItemsKeepingScope();
          }
        };

        const onMarqueeKeyDown = (ke: KeyboardEvent) => {
          if (ke.key === 'Escape') {
            ke.preventDefault();
            ke.stopPropagation();
            cancelMarquee();
          }
        };

        const onMarqueeDismiss = () => {
          cancelMarquee();
        };

        const onMarqueeMove = (ev: MouseEvent) => {
          if (cancelled) return;
          if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) <= 4) {
            return;
          }
          moved = true;

          const cur = latestRef.current;
          const vpEl = viewportRef.current;
          const rect = vpEl?.getBoundingClientRect();
          if (!rect) return;

          const fw = cur.frameWidth;
          const fh = cur.frameHeight;
          const scaleX = fw > 0 && rect.width > 0 ? rect.width / fw : 1;
          const scaleY = fh > 0 && rect.height > 0 ? rect.height / fh : 1;

          const x1 = Math.max(0, Math.min(fw, (startClientX - rect.left) / (scaleX || 1)));
          const y1 = Math.max(0, Math.min(fh, (startClientY - rect.top) / (scaleY || 1)));
          const x2 = Math.max(0, Math.min(fw, (ev.clientX - rect.left) / (scaleX || 1)));
          const y2 = Math.max(0, Math.min(fh, (ev.clientY - rect.top) / (scaleY || 1)));

          setMarqueeRect({
            left: Math.min(x1, x2),
            top: Math.min(y1, y2),
            width: Math.abs(x2 - x1),
            height: Math.abs(y2 - y1),
          });

          const worldStart = clientPointToMindMapWorld(
            startClientX,
            startClientY,
            rect,
            fw,
            fh,
            cur.doc.viewport
          );
          const worldEnd = clientPointToMindMapWorld(
            ev.clientX,
            ev.clientY,
            rect,
            fw,
            fh,
            cur.doc.viewport
          );
          const hit = computeMindMapMarqueeSelection(cur.doc, worldStart, worldEnd, {
            additiveNodeIds: initialNodeIds,
            additiveEdgeIds: initialEdgeIds,
          });

          const changed =
            hit.nodeIds.length !== lastNodeIds.length ||
            hit.edgeIds.length !== lastEdgeIds.length ||
            hit.nodeIds.some((id, idx) => id !== lastNodeIds[idx]) ||
            hit.edgeIds.some((id, idx) => id !== lastEdgeIds[idx]);

          if (changed) {
            lastNodeIds = hit.nodeIds;
            lastEdgeIds = hit.edgeIds;
            if (hit.nodeIds.length === 0 && hit.edgeIds.length === 0) {
              clearInnerItemsKeepingScope();
            } else {
              blurOuterReactFlowFocus();
              setActiveMindMapSelection({
                mindmapPath: [...cur.mindmapPath],
                nodeIds: hit.nodeIds,
                edgeIds: hit.edgeIds,
                summaryIds: [],
                boundaryIds: [],
                editingItemId: null,
              });
            }
          }
        };

        const onMarqueeUp = () => {
          cleanupMarqueeListeners();
          setMarqueeRect(null);
          if (!cancelled && !moved) {
            setConnectorSourceId(null);
            setConnectorCursorWorld(null);
            if (!isAdditive) {
              clearInnerItemsKeepingScope();
            }
          }
        };

        window.addEventListener('mousemove', onMarqueeMove);
        window.addEventListener('mouseup', onMarqueeUp);
        window.addEventListener('keydown', onMarqueeKeyDown, true);
        window.addEventListener('creative-neuro:mindmap-dismiss-transient', onMarqueeDismiss);
        return;
      }
    }

    const canStartPan = isRightOrMiddle || (e.button === 0 && isReading);

    if (e.button === 0 && !isBackgroundTarget) {
      setNodeContextMenu(null);
      setViewportContextMenu(null);
      setShowInnerShapePicker(false);
    }

    if (!canStartPan) return;

    setNodeContextMenu(null);
    setViewportContextMenu(null);
    setShowShapeMenu(false);
    setShowConnectorMenu(false);
    setShowInnerShapePicker(false);
    setReplaceUrlNodeId(null);

    e.stopPropagation();
    if (isRightOrMiddle) {
      e.preventDefault();
    }
    if (e.button === 2) {
      handleMindMapRightMouseDown(rightClickStateRef.current, e.clientX, e.clientY);
    }

    const containerScale = getCumulativeContainerScale();
    const vp = doc.viewport;
    panStateRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startVpX: vp.x,
      startVpY: vp.y,
      containerScale: containerScale || 1,
      moved: false,
      button: e.button,
    };
    setIsPanning(true);

    const onMove = (ev: MouseEvent) => {
      const st = panStateRef.current;
      if (!st) return;
      const dxScreen = ev.clientX - st.startClientX;
      const dyScreen = ev.clientY - st.startClientY;
      if (!st.moved && Math.hypot(dxScreen, dyScreen) > 5) {
        st.moved = true;
      }
      if (st.button === 2) {
        handleMindMapRightMouseMove(
          rightClickStateRef.current,
          ev.clientX,
          ev.clientY
        );
      }
      if (!st.moved) return;

      const cur = latestRef.current;
      const dxLocal = dxScreen / (st.containerScale || 1);
      const dyLocal = dyScreen / (st.containerScale || 1);
      setMindMapViewport(cur.mindmapPath, {
        ...cur.doc.viewport,
        x: st.startVpX + dxLocal,
        y: st.startVpY + dyLocal,
      });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const st = panStateRef.current;
      panStateRef.current = null;
      setIsPanning(false);

      if (st?.button === 2) {
        const action = handleMindMapRightMouseUp(
          rightClickStateRef.current,
          ev.clientX,
          ev.clientY,
          latestRef.current.doc.mode,
          Date.now()
        );
        applyRightClickAction(action);
        return;
      }

      if (st?.button === 0 && !st.moved) {
        setConnectorSourceId(null);
        setConnectorCursorWorld(null);
        setShowShapeMenu(false);
        setShowConnectorMenu(false);
        setNodeContextMenu(null);
        setViewportContextMenu(null);
        setActiveMindMapSelection(null);
        if (!isFocusedModal) {
          if (useProjectStore.getState().selectionFilter.diagram ?? true) {
            setSelectedNodes([mindmapPath[0]]);
          }
          setSelectedEdges([]);
        }
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Double-click empty space inside MindMap -> Floating Node (independent root)
  const handleViewportDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (doc.mode === 'reading' || e.button !== 0) return;

    const target = e.target as HTMLElement;
    const isBackgroundTarget =
      target === viewportRef.current || target?.dataset?.mindmapWorld === 'true';
    if (!isBackgroundTarget) return;

    const rect = viewportRef.current?.getBoundingClientRect();
    if (!rect) return;
    const worldPos = clientPointToMindMapWorld(
      e.clientX,
      e.clientY,
      rect,
      frameWidth,
      frameHeight,
      doc.viewport
    );
    const floatingId = addMindMapInnerNode(mindmapPath, {
      type: 'shape',
      position: { x: Math.round(worldPos.x - 78), y: Math.round(worldPos.y - 24) },
      label: messages().mmCanvas.floatingTopic,
      isFloating: true,
      isMindMapRoot: true,
      isMainRoot: false,
    });
    if (floatingId) {
      selectInnerNode(floatingId);
    }
  };

  const handleInnerNodeMouseDown = (
    e: React.MouseEvent,
    node: NeuroNode
  ) => {
    if (doc.mode === 'reading') {
      // Allow Reading mode viewport pan to start cleanly
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();
    setNodeContextMenu(null);
    setShowShapeMenu(false);
    setShowConnectorMenu(false);
    setShowInnerShapePicker(false);

    if (innerTool === 'connect') {
      if (!connectorSourceId) {
        setConnectorSourceId(node.id);
        setConnectorSourceHandle(null);
        selectInnerNode(node.id);
      } else if (connectorSourceId !== node.id) {
        createMindMapConnectorWithHandles(
          connectorSourceId,
          node.id,
          connectorSourceHandle
        );
      }
      return;
    }

    const startedWithShift = Boolean(e.shiftKey);
    const startedWithCmd = Boolean(e.metaKey || e.ctrlKey);
    if (startedWithShift) {
      selectInnerNode(node.id, true);
      return;
    }
    // #110: pressing an already-selected node of a multi-selection keeps the selection and drags the group
    const groupIds =
      selectionBelongsHere && activeMindMapSelection ? [...activeMindMapSelection.nodeIds] : [];
    const isGroupDrag =
      groupIds.length > 1 &&
      groupIds.includes(node.id) &&
      !(node.locked || node.data.locked) &&
      node.type !== 'mindmap';
    if (!startedWithCmd && !isGroupDrag) {
      selectInnerNode(node.id, false);
    }

    if (node.locked || node.data.locked) {
      if (startedWithCmd) selectInnerNode(node.id, true);
      return;
    }

    // Nested MindMap drags only from its header bar, matching Container Frame UX
    if (node.type === 'mindmap') {
      const targetEl = e.target as HTMLElement;
      if (!targetEl.closest('.mindmap-drag-handle')) {
        if (startedWithCmd) selectInnerNode(node.id, true);
        return;
      }
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const origX = node.position.x;
    const origY = node.position.y;
    const worldScale = getCumulativeWorldScale() || 1;
    const subtreeIds = getMindMapSubtreeIds(doc, node.id, true);
    const isTreeBranchCapable =
      node.type === 'shape' || node.type === 'text' || node.type === 'image';
    let moved = false;
    let cancelled = false;
    let cmdSuppressed = startedWithCmd;
    let latestPreview: MindMapDragPreview = { kind: 'none', draggedNodeId: node.id };
    let latestFinalPos: Point = { x: origX, y: origY };
    let latestOffsets = new Map<string, Point>();

    let groupDx = 0;
    let groupDy = 0;

    const updateDragState = () => {
      if (!moved || cancelled) return;
      if (isGroupDrag) {
        // same rule as a single node: ⌘ suppresses the structural preview
        latestPreview = cmdSuppressed
          ? { kind: 'none', draggedNodeId: node.id }
          : computeMindMapGroupDragPreview(doc, groupIds, node.id, groupDx, groupDy);
        setDragVisualState({
          draggedNodeId: latestPreview.draggedNodeId,
          offsets: latestOffsets,
          preview: latestPreview,
          proposedPosition: latestFinalPos,
          groupDelta: { ids: groupIds, dx: groupDx, dy: groupDy },
        });
        return;
      }
      if (isTreeBranchCapable && !cmdSuppressed) {
        latestPreview = computeMindMapDragPreview(doc, node.id, latestFinalPos);
      } else {
        latestPreview = { kind: 'none', draggedNodeId: node.id };
      }
      setDragVisualState({
        draggedNodeId: node.id,
        offsets: latestOffsets,
        preview: latestPreview,
        proposedPosition: latestFinalPos,
      });
    };

    const cleanupDragListeners = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onDragKeyDown, true);
      window.removeEventListener('keyup', onDragKeyUp, true);
    };

    const onDragKeyDown = (ke: KeyboardEvent) => {
      if (ke.key === 'Escape') {
        ke.preventDefault();
        ke.stopPropagation();
        cancelled = true;
        setDragVisualState(null);
        cleanupDragListeners();
        return;
      }
      if (ke.key === 'Meta' || ke.key === 'Control' || ke.metaKey || ke.ctrlKey) {
        if (!cmdSuppressed) {
          cmdSuppressed = true;
          updateDragState();
        }
      }
    };

    const onDragKeyUp = (ke: KeyboardEvent) => {
      if (ke.key === 'Meta' || ke.key === 'Control') {
        const nextCmd = Boolean(ke.metaKey || ke.ctrlKey);
        if (cmdSuppressed !== nextCmd) {
          cmdSuppressed = nextCmd;
          updateDragState();
        }
      }
    };

    const onMove = (ev: MouseEvent) => {
      if (cancelled) return;
      const dxScreen = ev.clientX - startX;
      const dyScreen = ev.clientY - startY;
      if (!moved && Math.hypot(dxScreen, dyScreen) < 3) return;
      if (!moved) {
        moved = true;
        if (startedWithCmd && !selectedInnerNodeIds.has(node.id)) {
          selectInnerNode(node.id, false);
        }
      }

      cmdSuppressed = Boolean(ev.metaKey || ev.ctrlKey);
      const dxWorld = dxScreen / worldScale;
      const dyWorld = dyScreen / worldScale;
      groupDx = Math.round(dxWorld);
      groupDy = Math.round(dyWorld);
      latestFinalPos = {
        x: Math.round(origX + dxWorld),
        y: Math.round(origY + dyWorld),
      };

      const offsets = new Map<string, Point>();
      for (const sid of subtreeIds) {
        offsets.set(sid, { x: dxWorld, y: dyWorld });
      }
      latestOffsets = offsets;
      updateDragState();
    };

    const onUp = (ev: MouseEvent) => {
      cleanupDragListeners();
      setDragVisualState(null);
      if (cancelled) return;
      if (!moved) {
        if (startedWithCmd) {
          selectInnerNode(node.id, true);
        } else if (isGroupDrag) {
          // a plain click (no movement) on one of several selected nodes narrows the selection to it
          selectInnerNode(node.id, false);
        }
        return;
      }

      if (isGroupDrag) {
        // One drag = one Undo step: a single store write on drop (the live preview never touches the store)
        // ⌘ on drop mirrors a single node: detach every top-level node that has a parent, otherwise a plain move
        const suppressedOnDropGroup = cmdSuppressed || Boolean(ev.metaKey || ev.ctrlKey);
        const anyHasParent = getMindMapGroupStructuralRoots(doc, groupIds).some(
          (id) => getMindMapParentId(doc, id) !== null
        );
        const groupPreview: MindMapDragPreview = suppressedOnDropGroup
          ? anyHasParent
            ? { kind: 'detach', draggedNodeId: node.id }
            : { kind: 'none', draggedNodeId: node.id }
          : latestPreview;
        commitMindMapGroupDragDrop(mindmapPath, groupIds, node.id, groupPreview, groupDx, groupDy);
        return;
      }

      const suppressedOnDrop = cmdSuppressed || Boolean(ev.metaKey || ev.ctrlKey);
      if (suppressedOnDrop) {
        const hasParent = getMindMapParentId(doc, node.id) !== null;
        if (isTreeBranchCapable || subtreeIds.length > 1) {
          commitMindMapNodeDragDrop(
            mindmapPath,
            node.id,
            hasParent
              ? { kind: 'detach', draggedNodeId: node.id }
              : { kind: 'none', draggedNodeId: node.id },
            latestFinalPos
          );
        } else {
          updateMindMapInnerNode(
            mindmapPath,
            node.id,
            { position: latestFinalPos },
            { recordHistory: true }
          );
        }
        return;
      }

      // Check if dragged node was dropped near a Summary bracket tip to assign into Summary
      if (isTreeBranchCapable && doc.summaries.length > 0 && !node.data.isSummaryNode) {
        const dropCx = latestFinalPos.x + (node.width ?? 156) / 2;
        const dropCy = latestFinalPos.y + (node.height ?? 48) / 2;
        for (const sum of doc.summaries) {
          if (sum.siblingIds.includes(node.id)) continue;
          const b = computeMindMapSummaryBounds(doc, sum);
          if (!b) continue;
          const sumAnchorCx = b.summaryAnchor.x + 75;
          const sumAnchorCy = b.summaryAnchor.y + 22;
          if (
            Math.hypot(dropCx - sumAnchorCx, dropCy - sumAnchorCy) < 70 ||
            Math.hypot(dropCx - b.tipPoint.x, dropCy - b.tipPoint.y) < 60
          ) {
            assignNodeToMindMapSummary(mindmapPath, sum.id, node.id);
            return;
          }
        }
      }

      if (isTreeBranchCapable || subtreeIds.length > 1) {
        commitMindMapNodeDragDrop(
          mindmapPath,
          node.id,
          isTreeBranchCapable ? latestPreview : { kind: 'none', draggedNodeId: node.id },
          latestFinalPos
        );
      } else {
        updateMindMapInnerNode(
          mindmapPath,
          node.id,
          { position: latestFinalPos },
          { recordHistory: true }
        );
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onDragKeyDown, true);
    window.addEventListener('keyup', onDragKeyUp, true);
  };

  const handleInnerNodeResize = (
    node: NeuroNode,
    e: React.MouseEvent,
    dir: ResizeDirection
  ) => {
    if (doc.mode === 'reading' || e.button !== 0 || node.locked || node.data.locked) {
      return;
    }
    e.stopPropagation();
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const startBounds = {
      x: node.position.x,
      y: node.position.y,
      width: node.width ?? node.measured?.width ?? (node.type === 'mindmap' ? 380 : node.type === 'diagram' ? 300 : 156),
      height: node.height ?? node.measured?.height ?? (node.type === 'mindmap' ? 260 : node.type === 'diagram' ? 220 : 48),
    };
    const worldScale = getCumulativeWorldScale() || 1;
    const isImage = node.type === 'image';
    const minW = node.type === 'mindmap' ? 240 : node.type === 'diagram' ? 200 : 60;
    const minH = node.type === 'mindmap' ? 160 : node.type === 'diagram' ? 140 : 32;

    const curState = useProjectStore.getState();
    const startSnapshot = {
      project: curState.project,
      boards: curState.boards,
      pages: curState.pages,
      nodes: JSON.parse(JSON.stringify(curState.nodes)),
      edges: curState.edges,
      activePageId: curState.activePageId,
    };
    const temporal = useProjectStore.temporal.getState();
    const wasTracking = temporal.isTracking;
    if (wasTracking) {
      temporal.pause();
    }

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / worldScale;
      const dy = (ev.clientY - startY) / worldScale;
      const next = computeResizedBounds(startBounds, dir, dx, dy, {
        minWidth: minW,
        minHeight: minH,
        maxWidth: 2400,
        maxHeight: 1800,
        shiftKey: isImage ? !ev.shiftKey : ev.shiftKey,
      });
      updateMindMapInnerNode(
        mindmapPath,
        node.id,
        {
          position: { x: next.x, y: next.y },
          width: next.width,
          height: next.height,
        },
        { recordHistory: false }
      );
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const dx = (ev.clientX - startX) / worldScale;
      const dy = (ev.clientY - startY) / worldScale;
      const next = computeResizedBounds(startBounds, dir, dx, dy, {
        minWidth: minW,
        minHeight: minH,
        maxWidth: 2400,
        maxHeight: 1800,
        shiftKey: isImage ? !ev.shiftKey : ev.shiftKey,
      });
      updateMindMapInnerNode(
        mindmapPath,
        node.id,
        {
          position: { x: next.x, y: next.y },
          width: next.width,
          height: next.height,
        },
        { recordHistory: false }
      );

      const hasChanged =
        next.width !== startBounds.width ||
        next.height !== startBounds.height ||
        next.x !== startBounds.x ||
        next.y !== startBounds.y;

      if (wasTracking) {
        temporal.resume();
      }
      if (hasChanged) {
        useProjectStore.temporal.setState((t) => {
          const pastStates = [...t.pastStates, startSnapshot];
          if (pastStates.length > 100) pastStates.shift();
          return { pastStates, futureStates: [] };
        });
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleImportImageFiles = async (
    files: FileList | null,
    clientPos?: { x: number; y: number }
  ) => {
    if (!files || files.length === 0) return;
    const file = Array.from(files).find(isImageFile);
    if (!file) return;

    const imported = await importImageFile(file, projectId);
    const { assetId } = imported;
    const dims = { width: imported.naturalWidth, height: imported.naturalHeight };

    const rect = viewportRef.current?.getBoundingClientRect();
    const worldPos =
      rect && clientPos
        ? clientPointToMindMapWorld(
            clientPos.x,
            clientPos.y,
            rect,
            frameWidth,
            frameHeight,
            doc.viewport
          )
        : rect
        ? clientPointToMindMapWorld(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
            rect,
            frameWidth,
            frameHeight,
            doc.viewport
          )
        : { x: 160, y: 120 };

    const targetW = Math.min(280, Math.max(140, dims.width));
    const targetH =
      dims.width > 0 ? Math.max(60, Math.round(targetW * (dims.height / dims.width))) : 160;

    const newId = addMindMapInnerNode(mindmapPath, {
      type: 'image',
      position: { x: Math.round(worldPos.x - targetW / 2), y: Math.round(worldPos.y - targetH / 2) },
      width: targetW,
      height: targetH,
      label: file.name || 'Image',
      data: {
        assetId,
        fileName: file.name,
        naturalWidth: dims.width,
        naturalHeight: dims.height,
      },
    });
    if (newId) selectInnerNode(newId);
  };

  const handleViewportDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (doc.mode === 'reading') return;
    const hasFiles = e.dataTransfer?.files && e.dataTransfer.files.length > 0;
    if (hasFiles) {
      e.preventDefault();
      e.stopPropagation();
      await handleImportImageFiles(e.dataTransfer.files, { x: e.clientX, y: e.clientY });
      return;
    }
    const uri =
      e.dataTransfer?.getData('text/uri-list') ||
      e.dataTransfer?.getData('text/plain') ||
      '';
    if (isImageUrlCandidate(uri)) {
      e.preventDefault();
      e.stopPropagation();
      const rect = viewportRef.current?.getBoundingClientRect();
      const worldPos = rect
        ? clientPointToMindMapWorld(
            e.clientX,
            e.clientY,
            rect,
            frameWidth,
            frameHeight,
            doc.viewport
          )
        : { x: 160, y: 120 };
      const newId = addMindMapInnerNode(mindmapPath, {
        type: 'image',
        position: { x: worldPos.x - 110, y: worldPos.y - 80 },
        width: 220,
        height: 160,
        label: messages().mmCanvas.image,
        data: { src: uri.trim() },
      });
      if (newId) selectInnerNode(newId);
    }
  };

  const startEditingInnerNode = (node: NeuroNode) => {
    if (doc.mode === 'reading') return;
    if (node.type === 'diagram') {
      setFocusedNestedDiagramTarget({ mindmapPath: [...mindmapPath], nodeId: node.id });
      return;
    }
    if (node.type === 'mindmap') {
      const nextPath = [...mindmapPath, node.id];
      if (onRequestFocusMindMap) {
        onRequestFocusMindMap(nextPath);
      } else {
        setFocusedMindMapId(node.id, nextPath);
      }
      return;
    }
    if (node.type === 'image') return;
    setEditingInnerId(node.id);
    setEditingInnerDraft(node.data.label || '');
    setActiveMindMapSelection({
      mindmapPath: [...mindmapPath],
      nodeIds: [node.id],
      edgeIds: [],
      summaryIds: [],
      boundaryIds: [],
      editingItemId: node.id,
    });
  };

  const commitInnerNodeLabel = (nodeId: string, overrideDraft?: string) => {
    if (editingInnerId !== nodeId) return;
    const rawDraft = overrideDraft !== undefined ? overrideDraft : editingInnerDraft;
    updateMindMapInnerNode(mindmapPath, nodeId, {
      data: { label: rawDraft.trim() || messages().defaults.untitled },
    });
    setEditingInnerId(null);
    if (activeMindMapSelection) {
      setActiveMindMapSelection({
        ...activeMindMapSelection,
        editingItemId: null,
        editingInitialValue: null,
      });
    }
  };

  const handleReplaceImageFile = async (targetNodeId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = Array.from(files).find(isImageFile);
    if (!file) return;
    const imported = await importImageFile(file, projectId);
    updateMindMapInnerNode(mindmapPath, targetNodeId, {
      data: {
        label: imported.label,
        assetId: imported.assetId,
        src: undefined,
        fileName: imported.fileName,
        naturalWidth: imported.naturalWidth,
        naturalHeight: imported.naturalHeight,
      },
    });
  };

  const liveDragDoc = useMemo(() => {
    if (!dragVisualState) return doc;
    if (dragVisualState.groupDelta) {
      const g = dragVisualState.groupDelta;
      return computeMindMapGroupLiveDragDocument(
        doc,
        g.ids,
        dragVisualState.draggedNodeId,
        dragVisualState.preview,
        g.dx,
        g.dy
      );
    }
    return computeMindMapLiveDragDocument(
      doc,
      dragVisualState.draggedNodeId,
      dragVisualState.preview,
      dragVisualState.proposedPosition
    );
  }, [doc, dragVisualState]);

  /** Nodes whose committed slot is highlighted during an attach / swap preview (one for a single drag, one per top-level node for a group). */
  const liveDragSlotNodes = useMemo(() => {
    if (
      !dragVisualState ||
      (dragVisualState.preview.kind !== 'attach' && dragVisualState.preview.kind !== 'swap')
    ) {
      return [];
    }
    if (dragVisualState.groupDelta) {
      const g = dragVisualState.groupDelta;
      return getMindMapGroupDragSlotNodes(
        doc,
        g.ids,
        dragVisualState.draggedNodeId,
        dragVisualState.preview,
        g.dx,
        g.dy
      );
    }
    return getMindMapDragSlotNodes(
      doc,
      dragVisualState.draggedNodeId,
      dragVisualState.preview,
      dragVisualState.proposedPosition
    );
  }, [doc, dragVisualState]);

  /** Every node that travels with the pointer in a group drag (top-level selected nodes + their subtrees). */
  const groupMoverIds = useMemo(() => {
    if (!dragVisualState?.groupDelta) return null;
    const ids = new Set<string>();
    for (const id of dragVisualState.groupDelta.ids) {
      for (const sid of getMindMapSubtreeIds(doc, id, true)) ids.add(sid);
    }
    return ids;
  }, [doc, dragVisualState?.groupDelta]);

  const renderedDocNodes = liveDragDoc.nodes;

  const visibleNodes = useMemo(
    () => renderedDocNodes.filter((n) => !n.hidden),
    [renderedDocNodes]
  );

  const computeClampedMenuPos = (
    clientX: number,
    clientY: number,
    menuW: number,
    menuH: number
  ) => {
    const fw = latestRef.current.frameWidth;
    const fh = latestRef.current.frameHeight;
    const rect = viewportRef.current?.getBoundingClientRect();
    const scaleX = rect && fw > 0 && rect.width > 0 ? rect.width / fw : 1;
    const scaleY = rect && fh > 0 && rect.height > 0 ? rect.height / fh : 1;
    const relX = rect ? (clientX - rect.left) / (scaleX || 1) : 100;
    const relY = rect ? (clientY - rect.top) / (scaleY || 1) : 100;
    return {
      x: Math.max(8, Math.min(Math.max(8, fw - menuW), relX)),
      y: Math.max(8, Math.min(Math.max(8, fh - menuH), relY)),
    };
  };

  const applyRightClickAction = (action: MindMapRightClickAction) => {
    if (action.type === 'open-node' || action.type === 'open-viewport') {
      lastMenuClientRef.current = { x: action.clientX, y: action.clientY };
    }
    if (action.type === 'open-node') {
      selectInnerNode(action.nodeId);
      const pos = computeClampedMenuPos(action.clientX, action.clientY, 212, 296);
      setViewportContextMenu(null);
      setNodeContextMenu({
        nodeId: action.nodeId,
        x: pos.x,
        y: pos.y,
      });
    } else if (action.type === 'open-viewport') {
      const pos = computeClampedMenuPos(action.clientX, action.clientY, 196, 268);
      setNodeContextMenu(null);
      setViewportContextMenu({
        x: pos.x,
        y: pos.y,
      });
    }
  };

  const openInnerNodeContextMenu = (e: React.MouseEvent, node: NeuroNode) => {
    e.preventDefault();
    e.stopPropagation();
    const action = handleMindMapContextMenuEvent(
      rightClickStateRef.current,
      e.clientX,
      e.clientY,
      node.id,
      doc.mode,
      Date.now()
    );
    applyRightClickAction(action);
  };

  const selectedSingleNode =
    selectedInnerNodeIds.size === 1
      ? doc.nodes.find((n) => selectedInnerNodeIds.has(n.id))
      : undefined;

  const selectedSingleEdge =
    selectedInnerEdgeIds.size === 1
      ? doc.edges.find((e) => selectedInnerEdgeIds.has(e.id))
      : undefined;

  const selectedSingleBoundary =
    selectedBoundaryIds.size === 1
      ? doc.boundaries.find((b) => selectedBoundaryIds.has(b.id))
      : undefined;

  const selectedSingleSummary =
    selectedSummaryIds.size === 1
      ? doc.summaries.find((s) => selectedSummaryIds.has(s.id))
      : undefined;

  const canCreateBoundary = useMemo(
    () =>
      selectedInnerNodeIds.size >= 1 &&
      resolveSiblingSpanSelection(doc, Array.from(selectedInnerNodeIds), 1) !== null,
    [doc, selectedInnerNodeIds]
  );

  const canCreateSummary = useMemo(
    () =>
      selectedInnerNodeIds.size >= 1 &&
      resolveSiblingSpanSelection(doc, Array.from(selectedInnerNodeIds), 1) !== null,
    [doc, selectedInnerNodeIds]
  );

  const handleSpanEdgeMouseDown = (
    kind: 'summary' | 'boundary',
    id: string,
    initialRect: { x: number; y: number; width: number; height: number },
    edge: 'top' | 'bottom' | 'left' | 'right',
    e: React.MouseEvent
  ) => {
    if (doc.mode === 'reading' || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const worldScale = getCumulativeWorldScale() || 1;
    let latestRect = { ...initialRect };
    setSpanDragPreview({ kind, id, rect: latestRect });

    const computeNextRect = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / worldScale;
      const dy = (ev.clientY - startY) / worldScale;
      const minSize = 28;
      if (edge === 'top') {
        const nextY = Math.min(initialRect.y + initialRect.height - minSize, initialRect.y + dy);
        return {
          x: initialRect.x,
          y: nextY,
          width: initialRect.width,
          height: initialRect.y + initialRect.height - nextY,
        };
      }
      if (edge === 'bottom') {
        return {
          x: initialRect.x,
          y: initialRect.y,
          width: initialRect.width,
          height: Math.max(minSize, initialRect.height + dy),
        };
      }
      if (edge === 'left') {
        const nextX = Math.min(initialRect.x + initialRect.width - minSize, initialRect.x + dx);
        return {
          x: nextX,
          y: initialRect.y,
          width: initialRect.x + initialRect.width - nextX,
          height: initialRect.height,
        };
      }
      return {
        x: initialRect.x,
        y: initialRect.y,
        width: Math.max(minSize, initialRect.width + dx),
        height: initialRect.height,
      };
    };

    const onMove = (ev: MouseEvent) => {
      latestRect = computeNextRect(ev);
      setSpanDragPreview({ kind, id, rect: latestRect });
    };

    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      latestRect = computeNextRect(ev);
      setSpanDragPreview(null);
      if (kind === 'summary') {
        updateMindMapSummarySpan(mindmapPath, id, latestRect);
      } else {
        updateMindMapBoundarySpan(mindmapPath, id, latestRect);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const [lockedActionBarPos, setLockedActionBarPos] = useState<{ left: number; top: number } | null>(null);

  const actionBarPos = useMemo(() => {
    if (selectedInnerNodeIds.size > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      for (const n of doc.nodes) {
        if (!selectedInnerNodeIds.has(n.id) || n.hidden) continue;
        const nw =
          n.width ??
          n.measured?.width ??
          (n.type === 'mindmap' ? 380 : n.type === 'diagram' ? 300 : 156);
        minX = Math.min(minX, n.position.x);
        minY = Math.min(minY, n.position.y);
        maxX = Math.max(maxX, n.position.x + nw);
      }
      if (minX < Infinity) {
        return computeMindMapActionBarPosition(
          { worldX: (minX + maxX) / 2, worldY: minY },
          doc.viewport,
          { width: frameWidth, height: frameHeight }
        );
      }
    }
    if (selectedSingleBoundary) {
      const b = computeMindMapBoundaryBounds(doc, selectedSingleBoundary);
      if (b) {
        const hasTitleSpace =
          Boolean(selectedSingleBoundary.title) ||
          editingBoundaryId === selectedSingleBoundary.id;
        return computeMindMapActionBarPosition(
          { worldX: b.x + b.width / 2, worldY: hasTitleSpace ? b.y - 30 : b.y },
          doc.viewport,
          { width: frameWidth, height: frameHeight }
        );
      }
    }
    if (selectedSingleSummary) {
      const sBounds = computeMindMapSummaryBounds(doc, selectedSingleSummary);
      if (sBounds) {
        return computeMindMapActionBarPosition(
          { worldX: sBounds.tipPoint.x, worldY: sBounds.contentMinY },
          doc.viewport,
          { width: frameWidth, height: frameHeight }
        );
      }
    }
    if (selectedSingleEdge) {
      const src = doc.nodes.find((n) => n.id === selectedSingleEdge.source);
      const tgt = doc.nodes.find((n) => n.id === selectedSingleEdge.target);
      if (src && tgt) {
        const sw = src.width ?? src.measured?.width ?? 156;
        const tw = tgt.width ?? tgt.measured?.width ?? 156;
        return computeMindMapActionBarPosition(
          {
            worldX: (src.position.x + sw / 2 + tgt.position.x + tw / 2) / 2,
            worldY: Math.min(src.position.y, tgt.position.y),
          },
          doc.viewport,
          { width: frameWidth, height: frameHeight }
        );
      }
    }
    return null;
  }, [
    selectedInnerNodeIds,
    selectedSingleBoundary,
    editingBoundaryId,
    selectedSingleSummary,
    selectedSingleEdge,
    doc,
    frameWidth,
    frameHeight,
  ]);

  const showInnerToolbar =
    doc.mode === 'editing' &&
    (isFocusedModal || isOuterSelected || selectionBelongsHere);

  useEffect(() => {
    if (
      doc.mode !== 'editing' ||
      (selectedInnerNodeIds.size === 0 &&
        !selectedSingleEdge &&
        !selectedSingleBoundary &&
        !selectedSingleSummary)
    ) {
      setLockedActionBarPos(null);
    }
  }, [
    doc.mode,
    selectedInnerNodeIds.size,
    selectedSingleEdge,
    selectedSingleBoundary,
    selectedSingleSummary,
  ]);

  const handleActionBarDragMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const base = lockedActionBarPos ?? actionBarPos ?? { left: 160, top: 8 };
      const startX = e.clientX;
      const startY = e.clientY;
      const onMove = (me: MouseEvent) => {
        setLockedActionBarPos({
          left: base.left + (me.clientX - startX),
          top: base.top + (me.clientY - startY),
        });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [lockedActionBarPos, actionBarPos]
  );

  return (
    <div
      ref={viewportRef}
      data-mindmap-viewport="true"
      data-testid={`mindmap-viewport-${currentMindMapId}`}
      data-mode={doc.mode}
      data-active-tool={innerTool}
      onMouseDown={handleMouseDown}
      onMouseMove={(e) => {
        if (doc.mode === 'editing' && innerTool === 'connect' && connectorSourceId) {
          const rect = viewportRef.current?.getBoundingClientRect();
          if (rect) {
            setConnectorCursorWorld(
              clientPointToMindMapWorld(
                e.clientX,
                e.clientY,
                rect,
                frameWidth,
                frameHeight,
                doc.viewport
              )
            );
          }
          const hitEl =
            typeof document !== 'undefined'
              ? (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)
              : null;
          const handleEl = hitEl?.closest?.('[data-mm-conn-handle-node]') as HTMLElement | null;
          const hitNodeId = handleEl?.dataset?.mmConnHandleNode;
          const hitSide = handleEl?.dataset?.mmConnHandleSide as MindMapPortSide | undefined;
          if (hitNodeId) {
            setConnectorPreviewTarget({ nodeId: hitNodeId, side: hitSide });
          } else {
            const nodeEl = hitEl?.closest?.('[data-testid^="mindmap-inner-node-"]') as HTMLElement | null;
            const testId = nodeEl?.getAttribute('data-testid') || '';
            const targetNodeId = testId.startsWith('mindmap-inner-node-')
              ? testId.slice('mindmap-inner-node-'.length)
              : null;
            setConnectorPreviewTarget(
              targetNodeId && targetNodeId !== connectorSourceId ? { nodeId: targetNodeId } : null
            );
          }
        } else if (connectorCursorWorld !== null || connectorPreviewTarget !== null) {
          setConnectorCursorWorld(null);
          setConnectorPreviewTarget(null);
        }
      }}
      onMouseLeave={() => {
        if (connectorCursorWorld !== null || connectorPreviewTarget !== null) {
          setConnectorCursorWorld(null);
          setConnectorPreviewTarget(null);
        }
      }}
      onClick={(e) => {
        if (!isFocusedModal && pageToolMode === 'connect') {
          return;
        }
        e.stopPropagation();
      }}
      onDoubleClick={handleViewportDoubleClick}
      onDragOver={(e) => {
        if (doc.mode !== 'reading') {
          e.preventDefault();
        }
      }}
      onDrop={handleViewportDrop}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const action = handleMindMapContextMenuEvent(
          rightClickStateRef.current,
          e.clientX,
          e.clientY,
          null,
          doc.mode,
          Date.now()
        );
        applyRightClickAction(action);
      }}
      className={`relative w-full h-full overflow-hidden select-none ${
        doc.mode === 'reading'
          ? isPanning
            ? 'cursor-grabbing'
            : 'cursor-grab'
          : innerTool !== 'select'
          ? 'cursor-crosshair'
          : isPanning
          ? 'cursor-grabbing'
          : 'cursor-default'
      } ${className}`}
    >
      <div
        data-mindmap-world="true"
        style={{
          transform: `translate(${doc.viewport.x}px, ${doc.viewport.y}px) scale(${doc.viewport.zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute top-0 left-0 w-full h-full"
      >
        <div
          ref={scaleProbeRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 w-[100px] h-[1px] opacity-0"
        />

        {/* Independent Boundary Boxes Layer (#66) */}
        {liveDragDoc.boundaries.map((bnd) => {
          const bBounds = computeMindMapBoundaryBounds(liveDragDoc, bnd);
          if (!bBounds) return null;
          const displayBndRect =
            spanDragPreview?.kind === 'boundary' && spanDragPreview.id === bnd.id
              ? spanDragPreview.rect
              : bBounds;
          const isBndSelected = selectedBoundaryIds.has(bnd.id);
          const bndParentNode = bnd.parentId
            ? liveDragDoc.nodes.find((n) => n.id === bnd.parentId)
            : undefined;
          const bndLayoutDir =
            bndParentNode?.data.mindMapLayout || liveDragDoc.defaultLayout || 'left-to-right';
          const bndEdges: ('top' | 'bottom' | 'left' | 'right')[] =
            bndLayoutDir === 'top-to-bottom' || bndLayoutDir === 'bottom-to-top'
              ? ['left', 'right']
              : ['top', 'bottom'];
          const bg = bnd.style?.backgroundColor || 'transparent';
          const borderColor = isBndSelected
            ? '#06b6d4'
            : bnd.style?.borderColor || '#6366f1';
          const borderStyle = bnd.style?.borderStyle || 'dashed';
          const borderWidth = bnd.style?.borderWidth ?? 1.5;

          return (
            <div
              key={bnd.id}
              data-testid={`mindmap-boundary-${bnd.id}`}
              data-selected={isBndSelected ? 'true' : 'false'}
              onMouseDown={(e) => {
                if (doc.mode === 'reading' || e.button !== 0) return;
                if (innerTool === 'connect') {
                  e.stopPropagation();
                  if (!connectorSourceId) {
                    setConnectorSourceId(bnd.id);
                  } else if (connectorSourceId !== bnd.id) {
                    createMindMapConnectorWithHandles(connectorSourceId, bnd.id);
                  }
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const scaleX = rect.width > 0 ? rect.width / Math.max(1, bBounds.width) : 1;
                const scaleY = rect.height > 0 ? rect.height / Math.max(1, bBounds.height) : 1;
                const relX = (e.clientX - rect.left) / scaleX;
                const relY = (e.clientY - rect.top) / scaleY;
                const nearEdgeOrTitle =
                  relX <= 12 ||
                  relX >= bBounds.width - 12 ||
                  relY <= 24 ||
                  relY >= bBounds.height - 12;
                if (!nearEdgeOrTitle) {
                  return;
                }
                e.stopPropagation();
                setActiveMindMapSelection({
                  mindmapPath: [...mindmapPath],
                  nodeIds: [],
                  edgeIds: [],
                  summaryIds: [],
                  boundaryIds: [bnd.id],
                  editingItemId: null,
                });
              }}
              onDoubleClick={(e) => {
                if (doc.mode === 'reading') return;
                e.stopPropagation();
                setEditingBoundaryId(bnd.id);
                setEditingBoundaryDraft(bnd.title || '');
              }}
              style={{
                transform: `translate(${displayBndRect.x}px, ${displayBndRect.y}px)`,
                width: `${displayBndRect.width}px`,
                height: `${displayBndRect.height}px`,
                backgroundColor: bg,
                borderColor,
                borderStyle,
                borderWidth: `${borderWidth}px`,
                zIndex: 2,
              }}
              className={`absolute top-0 left-0 rounded-2xl cursor-pointer transition-all ${
                isBndSelected ? 'ring-2 ring-cyan-400/60' : ''
              }`}
            >
              {isBndSelected &&
                doc.mode === 'editing' &&
                bndEdges.map((edge) => (
                  <div
                    key={edge}
                    data-testid={`mindmap-boundary-handle-${edge}`}
                    onMouseDown={(e) =>
                      handleSpanEdgeMouseDown('boundary', bnd.id, bBounds, edge, e)
                    }
                    className={
                      edge === 'top'
                        ? 'absolute -top-1.5 left-1/2 -translate-x-1/2 w-8 h-2.5 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ns-resize z-30'
                        : edge === 'bottom'
                        ? 'absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-8 h-2.5 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ns-resize z-30'
                        : edge === 'left'
                        ? 'absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-8 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ew-resize z-30'
                        : 'absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-8 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ew-resize z-30'
                    }
                  />
                ))}
            </div>
          );
        })}

        {/* Boundary Titles & Title Inputs Overlay (high z-index so never covered by nodes) */}
        {liveDragDoc.boundaries.map((bnd) => {
          const bBounds = computeMindMapBoundaryBounds(liveDragDoc, bnd);
          if (!bBounds) return null;
          const displayBndRect =
            spanDragPreview?.kind === 'boundary' && spanDragPreview.id === bnd.id
              ? spanDragPreview.rect
              : bBounds;
          const isBndSelected = selectedBoundaryIds.has(bnd.id);
          const borderColor = isBndSelected
            ? '#06b6d4'
            : bnd.style?.borderColor || '#6366f1';
          const isEditingBnd =
            editingBoundaryId === bnd.id || activeSelectionProp?.editingItemId === bnd.id;
          if (!isEditingBnd && !bnd.title) return null;
          const bndTitleFontSize = bnd.titleStyle?.fontSize ?? 11;
          const bndTitleColor = bnd.titleStyle?.color || bnd.style?.color || borderColor;
          const bndTitleTextAlign = bnd.titleStyle?.textAlign ?? 'left';
          const bndTitleVerticalAlign = bnd.titleStyle?.verticalAlign ?? 'middle';
          const bndTitleHeight = Math.max(24, bndTitleFontSize + 10);
          return (
            <div
              key={`bnd-title-${bnd.id}`}
              style={{
                transform: `translate(${displayBndRect.x + 8}px, ${displayBndRect.y - bndTitleHeight - 2}px)`,
                width: `${Math.max(144, displayBndRect.width - 16)}px`,
                minHeight: `${bndTitleHeight}px`,
                display: 'flex',
                alignItems: verticalAlignToFlex(bndTitleVerticalAlign),
                justifyContent:
                  bndTitleTextAlign === 'center'
                    ? 'center'
                    : bndTitleTextAlign === 'right'
                    ? 'flex-end'
                    : 'flex-start',
                zIndex: isEditingBnd ? 30 : 25,
              }}
              className="absolute top-0 left-0 pointer-events-none"
            >
              {isEditingBnd ? (
                <input
                  autoFocus
                  value={editingBoundaryId === bnd.id ? editingBoundaryDraft : bnd.title || ''}
                  onChange={(e) => setEditingBoundaryDraft(e.target.value)}
                  onMouseDown={(e) => e.stopPropagation()}
                  onBlur={() => {
                    updateMindMapBoundary(mindmapPath, bnd.id, {
                      title: editingBoundaryDraft.trim(),
                    });
                    setEditingBoundaryId(null);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      updateMindMapBoundary(mindmapPath, bnd.id, {
                        title: editingBoundaryDraft.trim(),
                      });
                      setEditingBoundaryId(null);
                    }
                    if (e.key === 'Escape') setEditingBoundaryId(null);
                  }}
                  placeholder={m.mmCanvas.boundaryTitle}
                  data-testid={`mindmap-boundary-title-input-${bnd.id}`}
                  style={{
                    fontSize: `${bndTitleFontSize}px`,
                    color: bndTitleColor,
                    textAlign: bndTitleTextAlign,
                  }}
                  className={`pointer-events-auto px-1.5 py-0.5 rounded font-semibold border border-cyan-500 outline-none w-36 backdrop-blur-[2px] shadow-sm ${
                    isDark
                      ? 'bg-slate-900/55 placeholder:text-slate-400 caret-cyan-400'
                      : 'bg-white/75 placeholder:text-slate-500 caret-cyan-600'
                  }`}
                />
              ) : (
                <span
                  data-testid={`mindmap-boundary-title-${bnd.id}`}
                  style={{
                    color: bndTitleColor,
                    backgroundColor: bnd.titleStyle?.backgroundColor || 'transparent',
                    fontSize: `${bndTitleFontSize}px`,
                    textAlign: bndTitleTextAlign,
                  }}
                  onDoubleClick={(e) => {
                    if (doc.mode === 'reading') return;
                    e.stopPropagation();
                    setEditingBoundaryId(bnd.id);
                    setEditingBoundaryDraft(bnd.title || '');
                  }}
                  className="pointer-events-auto inline-block px-1.5 py-0.5 rounded font-semibold whitespace-nowrap cursor-text"
                >
                  {bnd.title}
                </span>
              )}
            </div>
          );
        })}

        {/* Summary Brackets SVG Layer (#66) */}
        {liveDragDoc.summaries.length > 0 && (
          <svg
            data-testid="mindmap-summaries-svg"
            className="absolute top-0 left-0 overflow-visible pointer-events-none"
            style={{ width: 1, height: 1, zIndex: 3 }}
          >
            {liveDragDoc.summaries.map((sum) => {
              const bounds = computeMindMapSummaryBounds(liveDragDoc, sum);
              if (!bounds) return null;
              const isSumSelected = selectedSummaryIds.has(sum.id);
              const strokeColor = isSumSelected
                ? '#06b6d4'
                : sum.style?.borderColor || '#7c3aed';
              return (
                <g key={sum.id} data-testid={`mindmap-summary-${sum.id}`}>
                  {doc.mode === 'editing' && (
                    <path
                      d={bounds.bracketPathD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        e.stopPropagation();
                        setActiveMindMapSelection({
                          mindmapPath: [...mindmapPath],
                          nodeIds: [],
                          edgeIds: [],
                          summaryIds: [sum.id],
                          boundaryIds: [],
                          editingItemId: null,
                        });
                      }}
                    />
                  )}
                  <path
                    d={bounds.bracketPathD}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={isSumSelected ? 3 : 2.2}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}
          </svg>
        )}

        {/* Selected Summary Span Resize Frame (#66) */}
        {doc.mode === 'editing' &&
          liveDragDoc.summaries.map((sum) => {
            const isSumActive =
              selectedSummaryIds.has(sum.id) ||
              (selectedSingleNode?.data.isSummaryNode &&
                selectedSingleNode?.data.summaryId === sum.id);
            if (!isSumActive) return null;
            const bounds = computeMindMapSummaryBounds(liveDragDoc, sum);
            if (!bounds) return null;
            const baseRect = {
              x: bounds.contentMinX - 10,
              y: bounds.contentMinY - 10,
              width: bounds.contentMaxX - bounds.contentMinX + 20,
              height: bounds.contentMaxY - bounds.contentMinY + 20,
            };
            const displayRect =
              spanDragPreview?.kind === 'summary' && spanDragPreview.id === sum.id
                ? spanDragPreview.rect
                : baseRect;
            const sumEdges: ('top' | 'bottom' | 'left' | 'right')[] =
              bounds.side === 'top' || bounds.side === 'bottom'
                ? ['left', 'right']
                : ['top', 'bottom'];
            return (
              <div
                key={`sum-span-${sum.id}`}
                data-testid={`mindmap-summary-span-box-${sum.id}`}
                style={{
                  transform: `translate(${displayRect.x}px, ${displayRect.y}px)`,
                  width: `${displayRect.width}px`,
                  height: `${displayRect.height}px`,
                  zIndex: 4,
                }}
                className="absolute top-0 left-0 rounded-xl border-2 border-dashed border-cyan-400/80 bg-cyan-400/5 pointer-events-none"
              >
                {sumEdges.map((edge) => (
                  <div
                    key={edge}
                    data-testid={`mindmap-summary-handle-${edge}`}
                    onMouseDown={(e) =>
                      handleSpanEdgeMouseDown('summary', sum.id, baseRect, edge, e)
                    }
                    style={{ pointerEvents: 'auto' }}
                    className={
                      edge === 'top'
                        ? 'absolute -top-1.5 left-1/2 -translate-x-1/2 w-8 h-2.5 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ns-resize z-30'
                        : edge === 'bottom'
                        ? 'absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-8 h-2.5 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ns-resize z-30'
                        : edge === 'left'
                        ? 'absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-8 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ew-resize z-30'
                        : 'absolute -right-1.5 top-1/2 -translate-y-1/2 w-2.5 h-8 rounded-full bg-cyan-400 border border-slate-900 shadow cursor-ew-resize z-30'
                    }
                  />
                ))}
              </div>
            );
          })}

        {/* SVG Edges Layer (Branches + Connectors) */}
        <MindMapEdgeSvgLayer
          nodes={renderedDocNodes}
          edges={liveDragDoc.edges}
          boundaries={liveDragDoc.boundaries}
          docForBounds={liveDragDoc}
          selectedEdgeIds={selectedInnerEdgeIds}
          isDark={isDark}
          isReading={doc.mode === 'reading'}
          connectorPreview={
            doc.mode === 'editing' &&
            innerTool === 'connect' &&
            connectorSourceId &&
            connectorCursorWorld
              ? {
                  sourceId: connectorSourceId,
                  sourceHandle: connectorSourceHandle,
                  targetId: connectorPreviewTarget?.nodeId ?? null,
                  targetHandle: connectorPreviewTarget?.side ?? null,
                  targetPoint: connectorCursorWorld,
                  routingType: selectedConnectorType,
                }
              : null
          }
          onSelectEdge={(edge) => {
            setActiveMindMapSelection({
              mindmapPath: [...mindmapPath],
              nodeIds: [],
              edgeIds: [edge.id],
              summaryIds: [],
              boundaryIds: [],
              editingItemId: null,
            });
          }}
          onDoubleClickEdge={(edge) => {
            setEditingEdgeId(edge.id);
            setEditingEdgeDraft(edge.label || '');
          }}
          worldScale={getCumulativeWorldScale()}
          onUpdateEdge={(edgeId, patch) =>
            updateMindMapInnerEdge(mindmapPath, edgeId, patch)
          }
        />

        {/* Inner Nodes Layer */}
        {visibleNodes.map((n) => {
          const isInnerSelected = selectedInnerNodeIds.has(n.id);

          if (n.type === 'mindmap') {
            const nw = n.width ?? n.measured?.width ?? 380;
            const nh = n.height ?? n.measured?.height ?? 260;
            return (
              <div
                key={n.id}
                data-testid={`mindmap-inner-node-${n.id}`}
                data-node-type="mindmap"
                data-selected={isInnerSelected ? 'true' : 'false'}
                style={{
                  transform: `translate(${n.position.x}px, ${n.position.y}px)`,
                  width: `${nw}px`,
                  height: `${nh}px`,
                  zIndex: isInnerSelected ? 20 : 5,
                }}
                onMouseDown={(e) => handleInnerNodeMouseDown(e, n)}
                onContextMenu={(e) => openInnerNodeContextMenu(e, n)}
                className="absolute top-0 left-0"
              >
                <MindMapContainerBox
                  node={n}
                  mindmapPath={[...mindmapPath, n.id]}
                  isOuterSelected={isInnerSelected}
                  isDark={isDark}
                  onResizeMouseDown={(e, dir) => handleInnerNodeResize(n, e, dir)}
                  showPageActionBar={false}
                  resizeSuppressed={isConnectorEndpointNode(n.id, [...selectedInnerEdgeIds], (eid) =>
                    liveDragDoc.edges.find((e) => e.id === eid)
                  )}
                />
                {renderConnectorHandles(n.id)}
              </div>
            );
          }

          const w =
            n.width ??
            n.measured?.width ??
            (n.type === 'diagram' ? 300 : n.type === 'image' ? 220 : 156);
          const h =
            n.height ??
            n.measured?.height ??
            (n.type === 'diagram' ? 220 : n.type === 'image' ? 160 : 48);

          const isText = n.type === 'text';
          const isImage = n.type === 'image';
          const isDiagram = n.type === 'diagram';
          const shapeType = n.data.shapeType || 'rounded';
          const isCustomSvgShape =
            n.type === 'shape' &&
            (shapeType === 'diamond' ||
              shapeType === 'hexagon' ||
              shapeType === 'cylinder' ||
              shapeType === 'database');

          const bg =
            n.data.backgroundColor ||
            (isText || isImage ? 'transparent' : isDark ? '#1e293b' : '#ffffff');
          const border =
            n.data.borderColor ||
            (isText || isImage ? 'transparent' : isDark ? '#475569' : '#94a3b8');
          const textColor = n.data.color || (isDark ? '#f8fafc' : '#0f172a');
          const strokeWidth = n.data.borderWidth ?? (isText || isImage ? 0 : 1.5);
          const borderStyle = n.data.borderStyle || 'solid';
          const borderRadius =
            shapeType === 'pill' || shapeType === 'stadium' || shapeType === 'circle'
              ? '9999px'
              : shapeType === 'rectangle'
              ? '4px'
              : '10px';

          const isEditingThis =
            allowInlineEditHere &&
            (editingInnerId === n.id || activeSelectionProp?.editingItemId === n.id);
          const isSingleInnerSelected =
            allowInlineEditHere &&
            doc.mode !== 'reading' &&
            !isDiagram &&
            !isImage &&
            isInnerSelected &&
            activeMindMapSelection?.nodeIds.length === 1;
          const shouldRenderInnerInput = isEditingThis || isSingleInnerSelected;
          const resolvedInnerStyle = resolveNodeStyle(n.data, {
            fontSize: n.data.isSummaryNode ? 13 : 14,
            textAlign: 'center',
            verticalAlign: 'middle',
          });

          return (
            <div
              key={n.id}
              data-testid={`mindmap-inner-node-${n.id}`}
              data-node-type={n.type}
              data-is-root={n.data.isMindMapRoot ? 'true' : 'false'}
              data-is-main-root={n.data.isMainRoot ? 'true' : 'false'}
              data-is-floating={n.data.isFloating ? 'true' : 'false'}
              data-selected={isInnerSelected ? 'true' : 'false'}
              onMouseDown={(e) => handleInnerNodeMouseDown(e, n)}
              onContextMenu={(e) => openInnerNodeContextMenu(e, n)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startEditingInnerNode(n);
              }}
              style={{
                transform: `translate(${n.position.x}px, ${n.position.y}px)`,
                transition:
                  dragVisualState &&
                  (groupMoverIds
                    ? !groupMoverIds.has(n.id)
                    : dragVisualState.draggedNodeId !== n.id)
                    ? 'transform 140ms ease-out'
                    : undefined,
                width: `${w}px`,
                height: `${h}px`,
                backgroundColor: isCustomSvgShape || isDiagram ? 'transparent' : bg,
                borderColor:
                  isCustomSvgShape || isDiagram
                    ? 'transparent'
                    : isInnerSelected
                    ? '#06b6d4'
                    : border,
                borderWidth:
                  isCustomSvgShape || isDiagram ? 0 : `${strokeWidth}px`,
                borderStyle,
                color: textColor,
                fontSize: `${resolvedInnerStyle.fontSize}px`,
                fontWeight: n.data.fontWeight ?? 'normal',
                borderRadius,
                alignItems: verticalAlignToFlex(resolvedInnerStyle.verticalAlign),
                zIndex: isInnerSelected ? 15 : 4,
              }}
              className={`group/mmnode absolute top-0 left-0 flex justify-center transition-shadow ${
                doc.mode === 'reading' ? '' : 'cursor-pointer'
              } ${
                isInnerSelected
                  ? 'ring-2 ring-cyan-400 shadow-md shadow-cyan-500/20'
                  : ''
              } ${isDiagram || isImage ? '' : 'px-3 py-1.5'}`}
            >
              {doc.mode === 'editing' && (
                <InnerNodeResizeHandles
                  isSelected={isInnerSelected}
                  onResizeMouseDown={(e, dir) => handleInnerNodeResize(n, e, dir)}
                  disabled={
                    Boolean(n.locked || n.data.locked) ||
                    isConnectorEndpointNode(n.id, [...selectedInnerEdgeIds], (eid) =>
                      liveDragDoc.edges.find((e) => e.id === eid)
                    )
                  }
                />
              )}

              {isCustomSvgShape &&
                renderInnerShapeBackdrop(
                  shapeType,
                  bg,
                  isInnerSelected ? '#06b6d4' : border,
                  strokeWidth,
                  borderStyle
                )}

              {isImage ? (
                <MindMapInnerImageContent
                  node={n}
                  isDark={isDark}
                  isReading={doc.mode === 'reading'}
                  projectId={projectId}
                  imageScope={{ kind: 'mindmap', path: mindmapPath }}
                  onUpdateImageData={(patch, dims) =>
                    updateMindMapInnerNode(
                      mindmapPath,
                      n.id,
                      {
                        ...(dims ? { width: dims.width, height: dims.height } : {}),
                        data: patch,
                      },
                      { recordHistory: true }
                    )
                  }
                />
              ) : isDiagram ? (
                <MindMapInnerDiagramContent
                  node={n}
                  isDark={isDark}
                  onFocusDiagram={() =>
                    setFocusedNestedDiagramTarget({
                      mindmapPath: [...mindmapPath],
                      nodeId: n.id,
                    })
                  }
                />
              ) : shouldRenderInnerInput ? (
                <>
                  <input
                    ref={innerEditInputRef}
                    data-mindmap-ime-proxy={isEditingThis ? undefined : 'true'}
                    value={isEditingThis ? editingInnerDraft : ''}
                    onMouseDown={(e) => {
                      if (isEditingThis) e.stopPropagation();
                    }}
                    onDoubleClick={(e) => {
                      if (isEditingThis) e.stopPropagation();
                    }}
                    onChange={(e) => {
                      if (!isEditingThis && !isComposingRef.current) return;
                      setEditingInnerDraft(e.target.value);
                    }}
                    onCompositionStart={() => {
                      isComposingRef.current = true;
                      if (!isEditingThis) {
                        setEditingInnerId(n.id);
                        setEditingInnerDraft('');
                        if (activeMindMapSelection) {
                          setActiveMindMapSelection({
                            ...activeMindMapSelection,
                            editingItemId: n.id,
                            editingInitialValue: '',
                          });
                        }
                      }
                    }}
                    onCompositionEnd={(e) => {
                      isComposingRef.current = false;
                      setEditingInnerDraft(e.currentTarget.value);
                    }}
                    onBlur={() => {
                      isComposingRef.current = false;
                      if (isEditingThis) {
                        commitInnerNodeLabel(n.id);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (!isEditingThis) return;
                      e.stopPropagation();
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Tab' && !e.shiftKey) {
                        e.preventDefault();
                        commitInnerNodeLabel(n.id, e.currentTarget.value);
                        const childId = addMindMapChild(mindmapPath, n.id);
                        if (childId) selectInnerNode(childId);
                        return;
                      }
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitInnerNodeLabel(n.id, e.currentTarget.value);
                      }
                      if (e.key === 'Escape') {
                        setEditingInnerId(null);
                        if (activeMindMapSelection) {
                          setActiveMindMapSelection({
                            ...activeMindMapSelection,
                            editingItemId: null,
                            editingInitialValue: null,
                          });
                        }
                      }
                    }}
                    data-testid={`mindmap-inner-edit-input-${n.id}`}
                    style={
                      isEditingThis
                        ? {
                            textAlign: resolvedInnerStyle.textAlign,
                            color: textColor,
                            fontSize: `${resolvedInnerStyle.fontSize}px`,
                          }
                        : undefined
                    }
                    className={
                      isEditingThis
                        ? 'relative z-10 w-full bg-transparent outline-none border-b border-cyan-400'
                        : 'absolute inset-0 w-full h-full opacity-0 pointer-events-none bg-transparent outline-none'
                    }
                  />
                  {!isEditingThis && (
                    <span
                      style={{ textAlign: resolvedInnerStyle.textAlign }}
                      className="relative z-10 truncate w-full pointer-events-none"
                    >
                      {n.data.label || ''}
                    </span>
                  )}
                </>
              ) : (
                <span
                  style={{ textAlign: resolvedInnerStyle.textAlign }}
                  className="relative z-10 truncate w-full pointer-events-none"
                >
                  {n.data.label || ''}
                </span>
              )}

              {n.data.isMainRoot && (
                <span
                  data-testid={`mindmap-main-badge-${n.id}`}
                  title={m.mmCanvas.mainRoot}
                  className="absolute -top-2 -left-1.5 z-20 px-1 py-0 rounded-full text-[9px] font-bold bg-amber-400 text-slate-950 shadow-sm pointer-events-none flex items-center gap-0.5"
                >
                  <Star className="w-2.5 h-2.5 fill-current" />
                  <span>{m.mmCanvas.main}</span>
                </span>
              )}

              {/* Hover Collapse / Expand Toggle Pill on Parents (#64) — hidden in Connector mode so 4-way handles don't collide */}
              {doc.mode === 'editing' &&
                innerTool !== 'connect' &&
                !isDiagram &&
                getMindMapDescendantCount(doc, n.id) > 0 && (() => {
                  const descCount = getMindMapDescendantCount(doc, n.id);
                  const isCollapsedNode = Boolean(n.data.mindMapCollapsed);
                  const nodeDir = n.data.mindMapLayout || doc.defaultLayout;
                  const posClass =
                    nodeDir === 'right-to-left'
                      ? '-left-3 top-1/2 -translate-y-1/2'
                      : nodeDir === 'top-to-bottom'
                      ? 'left-1/2 -bottom-3 -translate-x-1/2'
                      : nodeDir === 'bottom-to-top'
                      ? 'left-1/2 -top-3 -translate-x-1/2'
                      : '-right-3 top-1/2 -translate-y-1/2';
                  return (
                    <button
                      type="button"
                      data-testid={`mindmap-collapse-toggle-${n.id}`}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMindMapNodeCollapse(mindmapPath, n.id);
                      }}
                      title={isCollapsedNode ? m.mmCanvas.expandCount(descCount) : m.mmCanvas.collapseSubtree}
                      className={`absolute ${posClass} z-20 min-w-[20px] h-5 px-1 rounded-full text-[10px] font-bold flex items-center justify-center border shadow-sm cursor-pointer transition-opacity ${
                        isCollapsedNode
                          ? 'opacity-100 bg-indigo-600 border-indigo-400 text-white'
                          : isDark
                          ? 'opacity-0 group-hover/mmnode:opacity-100 bg-slate-800 border-slate-600 text-slate-200 hover:bg-indigo-600 hover:text-white'
                          : 'opacity-0 group-hover/mmnode:opacity-100 bg-white border-slate-300 text-slate-700 hover:bg-indigo-600 hover:text-white'
                      }`}
                    >
                      {isCollapsedNode ? `+${descCount}` : '−'}
                    </button>
                  );
                })()}
              {renderConnectorHandles(n.id)}
            </div>
          );
        })}

        {/* Selected Connector endpoint / control handles: above every inner node (full circle, wins hit-test) */}
        <MindMapEdgeSvgLayer
          layer="handles"
          nodes={renderedDocNodes}
          edges={liveDragDoc.edges}
          boundaries={liveDragDoc.boundaries}
          docForBounds={liveDragDoc}
          selectedEdgeIds={selectedInnerEdgeIds}
          isDark={isDark}
          isReading={doc.mode === 'reading'}
          onSelectEdge={() => {}}
          worldScale={getCumulativeWorldScale()}
          onUpdateEdge={(edgeId, patch) =>
            updateMindMapInnerEdge(mindmapPath, edgeId, patch)
          }
        />

        {/* Live Drag-and-Drop XMind-Style Reflow Previews (#64) */}
        {dragVisualState && <div data-mindmap-transient="true" className="hidden" />}
        {dragVisualState && dragVisualState.preview.kind === 'attach' &&
          liveDragSlotNodes.map((slot) => (
            <div
              key={slot.id}
              data-testid="mindmap-drag-preview-attach"
              style={{
                transform: `translate(${slot.position.x}px, ${slot.position.y}px)`,
                width: `${slot.width ?? 156}px`,
                height: `${slot.height ?? 48}px`,
                zIndex: 2,
              }}
              className="absolute top-0 left-0 pointer-events-none rounded-xl border-2 border-dashed border-emerald-400/90 bg-emerald-400/15 shadow-sm"
            />
          ))}

        {dragVisualState && dragVisualState.preview.kind === 'detach' && (() => {
          const dn = renderedDocNodes.find((item) => item.id === dragVisualState.draggedNodeId);
          if (!dn) return null;
          return (
            <div
              data-testid="mindmap-drag-preview-detach"
              style={{ transform: `translate(${dn.position.x}px, ${dn.position.y - 24}px)`, zIndex: 40 }}
              className="absolute top-0 left-0 pointer-events-none px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/90 text-slate-950 shadow-md"
            >
              {m.mmCanvas.floating}
            </div>
          );
        })()}

        {dragVisualState && dragVisualState.preview.kind === 'swap' &&
          liveDragSlotNodes.map((slot) => (
            <div
              key={slot.id}
              data-testid="mindmap-drag-preview-swap"
              style={{
                transform: `translate(${slot.position.x}px, ${slot.position.y}px)`,
                width: `${slot.width ?? 156}px`,
                height: `${slot.height ?? 48}px`,
                zIndex: 2,
              }}
              className="absolute top-0 left-0 pointer-events-none rounded-xl border-2 border-dashed border-cyan-400/90 bg-cyan-400/15 shadow-sm"
            />
          ))}

        {children}
      </div>

      {/* MindMap Inner Node Context Menu (Add Child/Sibling, Collapse, 5 Inheritable Layouts, Delete) */}
      {nodeContextMenu && (() => {
        const ctxNode = doc.nodes.find((item) => item.id === nodeContextMenu.nodeId);
        if (!ctxNode) return null;
        const currentNodeLayout: MindMapLayoutDirection =
          ctxNode.data.mindMapLayout || doc.defaultLayout || 'left-to-right';
        const hasChildren = getMindMapDescendantCount(doc, ctxNode.id) > 0;
        // #280: only MindMaps on the Page are reachable by the AI; disabled while locked
        const aiExpand = topicExpansionAvailability(useProjectStore.getState(), mindmapPath, ctxNode.id);
        const LAYOUT_OPTIONS: { dir: MindMapLayoutDirection; label: string }[] = [
          { dir: 'left-to-right', label: m.mmCanvas.ltr },
          { dir: 'right-to-left', label: m.mmCanvas.rtl },
          { dir: 'top-to-bottom', label: m.mmCanvas.ttb },
          { dir: 'bottom-to-top', label: m.mmCanvas.btt },
          { dir: 'radial', label: m.mmCanvas.radial },
        ];
        return (
          <div
            data-testid="mindmap-node-context-menu"
            data-mindmap-transient="true"
            style={{ left: nodeContextMenu.x, top: nodeContextMenu.y }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className={`absolute z-50 w-52 py-1.5 rounded-xl border shadow-2xl text-xs ${
              isDark
                ? 'bg-slate-900 border-slate-700 text-slate-200'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            {aiExpand !== 'unsupported' && (
              <>
                <button
                  type="button"
                  data-testid="mindmap-ctx-ai-expand"
                  disabled={aiExpand === 'locked'}
                  title={aiExpand === 'locked' ? m.aiChat.expandTopicLocked : m.aiChat.expandTopicTitle}
                  onClick={() => {
                    requestTopicExpansion({ mindmapId: mindmapPath[0], nodeId: ctxNode.id });
                    setNodeContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left flex items-center gap-1.5 text-indigo-400 font-medium enabled:hover:bg-indigo-500/15 enabled:cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{m.aiChat.expandTopic}</span>
                </button>
                <div className="my-1 border-t border-slate-500/20" />
              </>
            )}
            <button
              type="button"
              data-testid="mindmap-ctx-add-child"
              onClick={() => {
                const cid = addMindMapChild(mindmapPath, ctxNode.id);
                if (cid) selectInnerNode(cid);
                setNodeContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left flex justify-between hover:bg-cyan-500/15 cursor-pointer"
            >
              <span>{m.mmCanvas.addChild}</span>
              <kbd className="text-[10px] opacity-60">Tab</kbd>
            </button>
            <button
              type="button"
              data-testid="mindmap-ctx-add-sibling"
              onClick={() => {
                const sid = addMindMapSibling(mindmapPath, ctxNode.id);
                if (sid) selectInnerNode(sid);
                setNodeContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left flex justify-between hover:bg-cyan-500/15 cursor-pointer"
            >
              <span>{m.mmCanvas.addSibling}</span>
              <kbd className="text-[10px] opacity-60">Enter</kbd>
            </button>
            {CLIPBOARD_ACTIONS.map((action) => (
              <button
                key={action.id}
                type="button"
                data-testid={`mindmap-ctx-${action.id}`}
                onClick={() => {
                  // Paste attaches under the right-clicked node; the others act on it (or the selection it is in)
                  void runClipboardAction(action.id, {
                    scope: { kind: 'mindmap', path: mindmapPath },
                    nodeId: ctxNode.id,
                    pointer: lastMenuClientRef.current,
                  });
                  setNodeContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left flex justify-between hover:bg-cyan-500/15 cursor-pointer"
              >
                <span>{action.label}</span>
                <kbd className="text-[10px] opacity-60">{action.shortcut}</kbd>
              </button>
            ))}
            {hasChildren && (
              <button
                type="button"
                data-testid="mindmap-ctx-collapse"
                onClick={() => {
                  toggleMindMapNodeCollapse(mindmapPath, ctxNode.id);
                  setNodeContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-cyan-500/15 cursor-pointer"
              >
                {ctxNode.data.mindMapCollapsed ? m.mmCanvas.expandSubtree : m.mmCanvas.collapseSubtreeMenu}
              </button>
            )}
            {getMindMapParentId(doc, ctxNode.id) === null &&
              !ctxNode.data.isSummaryNode &&
              doc.mainRootId !== ctxNode.id && (
                <button
                  type="button"
                  data-testid="mindmap-ctx-set-main"
                  onClick={() => {
                    setMindMapMainRoot(mindmapPath, ctxNode.id);
                    setNodeContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left flex items-center gap-1.5 text-amber-500 hover:bg-amber-500/15 cursor-pointer font-medium"
                >
                  <Star className="w-3 h-3 fill-current" />
                  <span>{m.mmCanvas.setMain}</span>
                </button>
              )}
            <div className="my-1 border-t border-slate-500/20" />
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider opacity-60">
              {m.mmCanvas.layoutInheritable}
            </div>
            {LAYOUT_OPTIONS.map((opt) => (
              <button
                key={opt.dir}
                type="button"
                data-testid={`mindmap-ctx-layout-${opt.dir}`}
                onClick={() => {
                  setMindMapNodeLayout(mindmapPath, ctxNode.id, opt.dir);
                  setNodeContextMenu(null);
                }}
                className={`w-full px-3 py-1 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer ${
                  currentNodeLayout === opt.dir ? 'text-cyan-400 font-semibold' : ''
                }`}
              >
                <span>{opt.label}</span>
                {currentNodeLayout === opt.dir && <span>✓</span>}
              </button>
            ))}
            <div className="my-1 border-t border-slate-500/20" />
            <button
              type="button"
              data-testid="mindmap-ctx-add-boundary"
              onClick={() => {
                const targetIds =
                  selectedInnerNodeIds.has(ctxNode.id) && canCreateBoundary
                    ? Array.from(selectedInnerNodeIds)
                    : [ctxNode.id];
                const bid = addMindMapBoundary(mindmapPath, targetIds);
                if (bid) {
                  setActiveMindMapSelection({
                    mindmapPath: [...mindmapPath],
                    nodeIds: [],
                    edgeIds: [],
                    summaryIds: [],
                    boundaryIds: [bid],
                    editingItemId: null,
                  });
                }
                setNodeContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-indigo-500/15 text-indigo-400 cursor-pointer"
            >
              {m.mmCanvas.addBoundary}
            </button>
            {canCreateSummary && selectedInnerNodeIds.has(ctxNode.id) && (
              <button
                type="button"
                data-testid="mindmap-ctx-add-summary"
                onClick={() => {
                  const sid = addMindMapSummary(
                    mindmapPath,
                    Array.from(selectedInnerNodeIds)
                  );
                  if (sid) {
                    setActiveMindMapSelection({
                      mindmapPath: [...mindmapPath],
                      nodeIds: [],
                      edgeIds: [],
                      summaryIds: [sid],
                      boundaryIds: [],
                      editingItemId: null,
                    });
                  }
                  setNodeContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-purple-500/15 text-purple-400 cursor-pointer"
              >
                {m.mmCanvas.addSummary}
              </button>
            )}
            <div className="my-1 border-t border-slate-500/20" />
            {ctxNode.type === 'image' && (
              <>
                {/* #291: AI image entries for an Image inside this MindMap (a locked one cannot change) */}
                {(() => {
                  const imageScope: ImageScope = { kind: 'mindmap', path: [...mindmapPath] };
                  const locked = Boolean(ctxNode.locked || ctxNode.data.locked);
                  const item = 'w-full px-3 py-1.5 text-left hover:bg-indigo-500/15 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40';
                  return (
                    <>
                      <button
                        type="button"
                        disabled={locked}
                        data-testid="mindmap-ctx-generate-image"
                        onClick={() => {
                          openGenerateImageDialog({ image: { scope: imageScope, nodeId: ctxNode.id } });
                          setNodeContextMenu(null);
                        }}
                        className={item}
                      >
                        {m.aiImageInner.generate}
                      </button>
                      {canRegenerateImage(ctxNode) && (
                        <button
                          type="button"
                          disabled={locked}
                          data-testid="mindmap-ctx-regenerate-image"
                          onClick={() => {
                            void requestRegenerateImage(imageScope, ctxNode.id);
                            setNodeContextMenu(null);
                          }}
                          className={item}
                        >
                          {m.aiImagePending.regenerate}
                        </button>
                      )}
                      {canEditImage(ctxNode) && (
                        <button
                          type="button"
                          disabled={locked}
                          data-testid="mindmap-ctx-edit-image"
                          onClick={() => {
                            openEditImageDialog({ scope: imageScope, nodeId: ctxNode.id });
                            setNodeContextMenu(null);
                          }}
                          className={item}
                        >
                          {m.aiImageEdit.edit}
                        </button>
                      )}
                    </>
                  );
                })()}
                <button
                  type="button"
                  data-testid="mindmap-ctx-replace-image-file"
                  onClick={() => {
                    setReplaceImageTargetId(ctxNode.id);
                    setNodeContextMenu(null);
                    setTimeout(() => replaceImageInputRef.current?.click(), 0);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-cyan-500/15 cursor-pointer"
                >
                  {m.mmCanvas.replaceFile}
                </button>
                <button
                  type="button"
                  data-testid="mindmap-ctx-replace-image-url"
                  onClick={() => {
                    setReplaceUrlNodeId(ctxNode.id);
                    setReplaceUrlDraft(ctxNode.data.src || '');
                    setNodeContextMenu(null);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-cyan-500/15 cursor-pointer"
                >
                  {m.mmCanvas.replaceUrl}
                </button>
              </>
            )}
            <button
              type="button"
              data-testid="mindmap-ctx-toggle-lock"
              onClick={() => {
                const nextLocked = !(ctxNode.locked || ctxNode.data.locked);
                updateMindMapInnerNode(mindmapPath, ctxNode.id, {
                  locked: nextLocked,
                  data: { locked: nextLocked },
                });
                setNodeContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-cyan-500/15 cursor-pointer"
            >
              <span>{ctxNode.locked || ctxNode.data.locked ? m.mmCanvas.unlockNode : m.mmCanvas.lockNode}</span>
              <span className="text-[10px] opacity-60">
                {ctxNode.locked || ctxNode.data.locked ? 'Locked' : 'Unlocked'}
              </span>
            </button>
            <button
              type="button"
              data-testid="mindmap-ctx-delete"
              onClick={() => {
                deleteMindMapSelection(mindmapPath, {
                  nodeIds: [ctxNode.id],
                  deleteSubtree: true,
                });
                setNodeContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/15 cursor-pointer"
            >
              {m.mmCanvas.deleteNode}
            </button>
          </div>
        );
      })()}

      {/* MindMap Viewport Right-Click Context Menu (Editing tools-only vs Reading compact) */}
      {viewportContextMenu && (() => {
        const menuItems = getMindMapViewportContextMenuItems(
          doc.mode,
          Boolean(doc.mainRootId),
          isFocusedModal
        );
        const ensureOuterSelectedForPage = () => {
          if (!isFocusedModal && mindmapPath.length === 1 && !selectionBelongsHere) {
            if (useProjectStore.getState().selectionFilter.diagram ?? true) {
              setSelectedNodes([mindmapPath[0]]);
            }
          }
        };
        const activateTool = (tool: InnerToolType) => {
          setInnerTool(tool);
          setConnectorSourceId(null);
          setConnectorCursorWorld(null);
          setShowShapeMenu(false);
          setShowConnectorMenu(false);
          if (selectedInnerNodeIds.size === 0) {
            ensureOuterSelectedForPage();
          }
          setViewportContextMenu(null);
        };
        return (
          <MindMapViewportContextMenu
            mode={doc.mode}
            x={viewportContextMenu.x}
            y={viewportContextMenu.y}
            innerTool={innerTool}
            selectedInnerShape={selectedInnerShape}
            selectedConnectorType={selectedConnectorType}
            menuItems={menuItems}
            isDark={isDark}
            onPaste={() => {
              void runClipboardAction('paste', {
                scope: { kind: 'mindmap', path: mindmapPath },
                pointer: lastMenuClientRef.current,
              });
              setViewportContextMenu(null);
            }}
            onSelectTool={activateTool}
            onSelectShape={(shape) => {
              setSelectedInnerShape(shape);
              activateTool('shape');
            }}
            onSelectConnector={(routingType) => {
              setSelectedConnectorType(routingType);
              setDefaultEdgeRoutingType(routingType);
              activateTool('connect');
            }}
            onAction={(actionId) => {
              if (actionId === 'fit') {
                const fitVp = computeMindMapViewportForFit(
                  doc.nodes,
                  frameWidth,
                  frameHeight,
                  24
                );
                setMindMapViewport(mindmapPath, fitVp);
                setViewportContextMenu(null);
                return;
              }
              if (actionId === 'back-to-main') {
                focusMainRootInMindMap(mindmapPath, frameWidth, frameHeight);
                setViewportContextMenu(null);
                return;
              }
              if (actionId === 'switch-editing') {
                setMindMapMode(mindmapPath, 'editing');
                setViewportContextMenu(null);
                return;
              }
              setViewportContextMenu(null);
              if (onRequestFocusMindMap) {
                onRequestFocusMindMap(mindmapPath);
              } else {
                setFocusedMindMapId(currentMindMapId, mindmapPath);
              }
            }}
          />
        );
      })()}

      {/* Hidden Replace Image File Input (for node context menu Replace Image File) */}
      <input
        ref={replaceImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          if (replaceImageTargetId) {
            handleReplaceImageFile(replaceImageTargetId, e.target.files);
            setReplaceImageTargetId(null);
          }
          e.target.value = '';
        }}
      />

      {/* Replace Inner Image URL Modal Prompt */}
      {replaceUrlNodeId && (
        <form
          data-mindmap-transient="true"
          data-testid="mindmap-replace-image-url-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!isImageUrlCandidate(replaceUrlDraft)) return;
            updateMindMapInnerNode(mindmapPath, replaceUrlNodeId, {
              data: {
                src: replaceUrlDraft.trim(),
                assetId: undefined,
                fileName: undefined,
              },
            });
            setReplaceUrlNodeId(null);
            setReplaceUrlDraft('');
          }}
          onMouseDown={(e) => e.stopPropagation()}
          className={`absolute top-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border shadow-lg ${
            isDark
              ? 'bg-slate-900 border-slate-700 text-slate-100'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <span className="text-[11px] opacity-70">Image URL:</span>
          <input
            autoFocus
            value={replaceUrlDraft}
            onChange={(e) => setReplaceUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') setReplaceUrlNodeId(null);
            }}
            placeholder="https://..."
            className="text-xs px-1.5 py-0.5 rounded border border-cyan-500 bg-transparent outline-none w-44"
          />
          <button
            type="submit"
            className="px-2 py-0.5 rounded bg-cyan-500 text-slate-950 text-[11px] font-semibold cursor-pointer"
          >
            {m.mmCanvas.apply}
          </button>
        </form>
      )}

      {/* Inline Connector Edge Label Editor */}
      {editingEdgeId && (() => {
        const editingEdge = liveDragDoc.edges.find((e) => e.id === editingEdgeId);
        const editSrc = editingEdge
          ? renderedDocNodes.find((n) => n.id === editingEdge.source)
          : undefined;
        const editTgt = editingEdge
          ? renderedDocNodes.find((n) => n.id === editingEdge.target)
          : undefined;
        let editorStyle: React.CSSProperties = {
          left: '50%',
          top: '24px',
          transform: 'translate(-50%, 0)',
        };
        if (editingEdge && editSrc && editTgt) {
          const isBranch = (editingEdge.data?.edgeKind || 'branch') === 'branch';
          const branchLayout =
            editSrc.data.mindMapLayout || liveDragDoc.defaultLayout || 'left-to-right';
          const geom = buildMindMapEdgePath(
            editSrc,
            editTgt,
            editingEdge.data?.routingType || (isBranch ? 'bezier' : 'smoothstep'),
            {
              isBranch,
              branchLayout,
              sourceHandle: editingEdge.sourceHandle,
              targetHandle: editingEdge.targetHandle,
              strokeWidth: editingEdge.data?.strokeWidth ?? (isBranch ? 2.2 : 2),
            },
            isBranch ? undefined : renderedDocNodes,
            isBranch ? undefined : { ...editingEdge.data, label: editingEdge.label }
          );
          const localX = geom.labelX * doc.viewport.zoom + doc.viewport.x;
          const localY = geom.labelY * doc.viewport.zoom + doc.viewport.y;
          const clampedX = Math.max(120, Math.min(Math.max(120, frameWidth - 120), localX));
          const clampedY = Math.max(24, Math.min(Math.max(24, frameHeight - 24), localY));
          editorStyle = {
            left: `${clampedX}px`,
            top: `${clampedY}px`,
            transform: 'translate(-50%, -50%)',
          };
        }
        return (
          <form
            data-mindmap-transient="true"
            onSubmit={(e) => {
              e.preventDefault();
              updateMindMapInnerEdge(mindmapPath, editingEdgeId, {
                label: editingEdgeDraft.trim() || undefined,
                data: { label: editingEdgeDraft.trim() || undefined },
              });
              setEditingEdgeId(null);
            }}
            onMouseDown={(e) => e.stopPropagation()}
            style={editorStyle}
            className={`absolute z-40 flex items-center gap-1.5 px-2.5 py-1 rounded-lg border shadow-lg ${
              isDark
                ? 'bg-slate-900 border-slate-700 text-slate-100'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <span className="text-[11px] opacity-70">Edge Label:</span>
            <input
              autoFocus
              value={editingEdgeDraft}
              data-testid={`mindmap-edge-label-input-${editingEdgeId}`}
              onChange={(e) => setEditingEdgeDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') setEditingEdgeId(null);
              }}
              className="text-xs px-1.5 py-0.5 rounded border border-cyan-500 bg-transparent outline-none w-36"
            />
            <button
              type="submit"
              className="px-2 py-0.5 rounded bg-cyan-500 text-slate-950 text-[11px] font-semibold cursor-pointer"
            >
              {m.mmCanvas.save}
            </button>
          </form>
        );
      })()}

      {/* Selected Inner Node / Multi-Sibling / Edge / Boundary / Summary Quick Controls */}
      {doc.mode === 'editing' &&
        (selectedInnerNodeIds.size > 0 ||
          selectedSingleEdge ||
          selectedSingleBoundary ||
          selectedSingleSummary) && (
        <div
          data-testid={`mindmap-inner-actionbar-${currentMindMapId}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          style={
            (lockedActionBarPos ?? actionBarPos)
              ? {
                  left: `${(lockedActionBarPos ?? actionBarPos)!.left}px`,
                  top: `${(lockedActionBarPos ?? actionBarPos)!.top}px`,
                  transform: 'translateX(-50%)',
                }
              : { top: '8px', right: '8px' }
          }
          className={`absolute z-30 flex items-center gap-1 px-2 py-1 rounded-xl border shadow-lg ${
            isDark
              ? 'bg-slate-900/95 border-slate-700 text-slate-200'
              : 'bg-white/95 border-slate-200 text-slate-800'
          }`}
        >
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={handleActionBarDragMouseDown}
            title={m.nodeBar.dragToolbar}
            aria-label={m.nodeBar.dragToolbar}
            className="nodrag nopan cursor-grab active:cursor-grabbing p-0.5 -ml-0.5 text-slate-400 hover:text-cyan-400 transition shrink-0"
            data-testid="floating-bar-drag-handle"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>
          {selectedInnerNodeIds.size >= 2 && (
            <div className="relative">
              <button
                type="button"
                title={m.mmCanvas.alignDistribute}
                data-testid="mindmap-inner-align-trigger"
                onClick={() => setShowInnerAlignMenu((v) => !v)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                  showInnerAlignMenu
                    ? 'bg-cyan-500/20 text-cyan-400'
                    : isDark
                    ? 'hover:bg-slate-800 text-slate-200'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <AlignCenterVertical className="w-3.5 h-3.5" />
                <span>{m.nodeBar.align}</span>
              </button>
              {showInnerAlignMenu && (
                <div
                  className={`absolute left-0 top-full mt-1.5 p-2 rounded-xl border shadow-2xl w-[152px] z-50 space-y-1.5 ${
                    isDark
                      ? 'bg-slate-900 border-slate-700 text-slate-200'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {m.nodeBar.alignHorizontal}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { action: 'align-left', label: m.nodeBar.alignLeft, icon: AlignStartVertical },
                        { action: 'align-center-h', label: m.nodeBar.alignCenterH, icon: AlignCenterVertical },
                        { action: 'align-right', label: m.nodeBar.alignRight, icon: AlignEndVertical },
                      ] as const
                    ).map(({ action, label, icon: Icon }) => (
                      <button
                        key={action}
                        type="button"
                        title={label}
                        data-testid={`mindmap-${action}`}
                        onClick={() => {
                          alignMindMapNodes(
                            mindmapPath,
                            Array.from(selectedInnerNodeIds),
                            action as AlignmentActionType
                          );
                          setShowInnerAlignMenu(false);
                        }}
                        className={`p-1.5 rounded-md flex items-center justify-center cursor-pointer transition ${
                          isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {m.nodeBar.alignVertical}
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { action: 'align-top', label: m.nodeBar.alignTop, icon: AlignStartHorizontal },
                        { action: 'align-center-v', label: m.nodeBar.alignCenterV, icon: AlignCenterHorizontal },
                        { action: 'align-bottom', label: m.nodeBar.alignBottom, icon: AlignEndHorizontal },
                      ] as const
                    ).map(({ action, label, icon: Icon }) => (
                      <button
                        key={action}
                        type="button"
                        title={label}
                        data-testid={`mindmap-${action}`}
                        onClick={() => {
                          alignMindMapNodes(
                            mindmapPath,
                            Array.from(selectedInnerNodeIds),
                            action as AlignmentActionType
                          );
                          setShowInnerAlignMenu(false);
                        }}
                        className={`p-1.5 rounded-md flex items-center justify-center cursor-pointer transition ${
                          isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                  {selectedInnerNodeIds.size >= 3 && (
                    <>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {m.nodeBar.distribute}
                      </div>
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          title={m.nodeBar.distributeH}
                          data-testid="mindmap-distribute-h"
                          onClick={() => {
                            alignMindMapNodes(
                              mindmapPath,
                              Array.from(selectedInnerNodeIds),
                              'distribute-h'
                            );
                            setShowInnerAlignMenu(false);
                          }}
                          className={`p-1.5 rounded-md flex items-center justify-center gap-1 text-[11px] cursor-pointer transition ${
                            isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <DistributeHorizontalIcon className="w-3.5 h-3.5" />
                          <span>{m.nodeBar.horiz}</span>
                        </button>
                        <button
                          type="button"
                          title={m.nodeBar.distributeV}
                          data-testid="mindmap-distribute-v"
                          onClick={() => {
                            alignMindMapNodes(
                              mindmapPath,
                              Array.from(selectedInnerNodeIds),
                              'distribute-v'
                            );
                            setShowInnerAlignMenu(false);
                          }}
                          className={`p-1.5 rounded-md flex items-center justify-center gap-1 text-[11px] cursor-pointer transition ${
                            isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <DistributeVerticalIcon className="w-3.5 h-3.5" />
                          <span>{m.nodeBar.vert}</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {canCreateSummary && (
            <button
              type="button"
              data-testid="mindmap-action-add-summary"
              onClick={() => {
                const sid = addMindMapSummary(
                  mindmapPath,
                  Array.from(selectedInnerNodeIds)
                );
                if (sid) {
                  setActiveMindMapSelection({
                    mindmapPath: [...mindmapPath],
                    nodeIds: [],
                    edgeIds: [],
                    summaryIds: [sid],
                    boundaryIds: [],
                    editingItemId: null,
                  });
                }
              }}
              className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 text-[10px] font-semibold cursor-pointer"
            >
              + Summary
            </button>
          )}
          {canCreateBoundary && (
            <button
              type="button"
              data-testid="mindmap-action-add-boundary"
              onClick={() => {
                const bid = addMindMapBoundary(
                  mindmapPath,
                  Array.from(selectedInnerNodeIds)
                );
                if (bid) {
                  setActiveMindMapSelection({
                    mindmapPath: [...mindmapPath],
                    nodeIds: [],
                    edgeIds: [],
                    summaryIds: [],
                    boundaryIds: [bid],
                    editingItemId: null,
                  });
                }
              }}
              className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-400 hover:bg-indigo-500/30 text-[10px] font-semibold cursor-pointer"
            >
              + Boundary
            </button>
          )}
          {selectedSingleBoundary && (
            <>
              {MINDMAP_INNER_COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.label}
                  type="button"
                  title={m.mmCanvas.boundaryStyle(mindMapSwatchName(m, sw.label))}
                  onClick={() =>
                    updateMindMapBoundary(mindmapPath, selectedSingleBoundary.id, {
                      style: {
                        backgroundColor:
                          sw.bg === 'transparent' ? 'transparent' : `${sw.bg}22`,
                        borderColor:
                          sw.border === 'transparent' ? '#6366f1' : sw.border,
                        borderStyle: 'dashed',
                      },
                    })
                  }
                  style={{
                    backgroundColor: sw.bg,
                    borderColor: sw.border === 'transparent' ? '#94a3b8' : sw.border,
                  }}
                  className="w-4 h-4 rounded border cursor-pointer hover:scale-110 transition"
                />
              ))}
              <div className="relative">
                <button
                  type="button"
                  title={m.mmCanvas.titleStyle}
                  data-testid="mindmap-boundary-title-style-trigger"
                  onClick={() => setShowBoundaryTitleStyleMenu((v) => !v)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                    showBoundaryTitleStyleMenu
                      ? 'bg-cyan-500/20 text-cyan-400'
                      : isDark
                      ? 'hover:bg-slate-800 text-slate-200'
                      : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <Type className="w-3 h-3" />
                  <span>{m.mmCanvas.titleStyle}</span>
                </button>
                {showBoundaryTitleStyleMenu && (
                  <div
                    className={`absolute left-0 top-full mt-1.5 p-2 rounded-xl border shadow-2xl w-56 z-50 space-y-2 ${
                      isDark
                        ? 'bg-slate-900 border-slate-700 text-slate-200'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {m.mmCanvas.titleBackground}
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[
                        { label: 'Transparent', value: 'transparent' },
                        { label: 'White', value: '#ffffff' },
                        { label: 'Dark Slate', value: '#1e293b' },
                        { label: 'Indigo', value: '#6366f1' },
                        { label: 'Cyan', value: '#06b6d4' },
                        { label: 'Emerald', value: '#10b981' },
                        { label: 'Amber', value: '#f59e0b' },
                        { label: 'Rose', value: '#f43f5e' },
                      ].map((sw) => (
                        <button
                          key={sw.label}
                          type="button"
                          title={m.mmCanvas.titleBg(colorName(m, sw.label))}
                          data-testid={`mindmap-boundary-title-bg-${sw.label}`}
                          onClick={() =>
                            updateMindMapBoundary(mindmapPath, selectedSingleBoundary.id, {
                              titleStyle: { backgroundColor: sw.value },
                            })
                          }
                          style={{
                            backgroundColor: sw.value,
                            borderColor: sw.value === 'transparent' ? '#94a3b8' : sw.value,
                          }}
                          className="w-5 h-5 rounded border cursor-pointer hover:scale-110 transition"
                        />
                      ))}
                    </div>
                    <div className="pt-1 border-t border-slate-700/30 space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {m.mmCanvas.titleTextStyle}
                      </div>
                      <TextStylePalette
                        embedded
                        color={
                          selectedSingleBoundary.titleStyle?.color ||
                          selectedSingleBoundary.style?.color ||
                          selectedSingleBoundary.style?.borderColor ||
                          '#6366f1'
                        }
                        fontSize={selectedSingleBoundary.titleStyle?.fontSize ?? 11}
                        textAlign={selectedSingleBoundary.titleStyle?.textAlign ?? 'left'}
                        verticalAlign={selectedSingleBoundary.titleStyle?.verticalAlign ?? 'middle'}
                        isDark={isDark}
                        onApplyStyle={(patch) =>
                          updateMindMapBoundary(mindmapPath, selectedSingleBoundary.id, {
                            titleStyle: {
                              ...(patch.color !== undefined ? { color: patch.color } : {}),
                              ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : {}),
                              ...(patch.textAlign !== undefined ? { textAlign: patch.textAlign } : {}),
                              ...(patch.verticalAlign !== undefined
                                ? { verticalAlign: patch.verticalAlign }
                                : {}),
                            },
                          })
                        }
                        onClose={() => setShowBoundaryTitleStyleMenu(false)}
                      />
                    </div>
                  </div>
                )}
              </div>
              <button
                type="button"
                title={m.mmCanvas.deleteBoundary}
                data-testid="mindmap-boundary-delete"
                onClick={() =>
                  deleteMindMapSelection(mindmapPath, {
                    boundaryIds: [selectedSingleBoundary.id],
                  })
                }
                className="p-1 rounded hover:bg-rose-500/20 text-rose-500 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {selectedSingleSummary && (
            <button
              type="button"
              title={m.mmCanvas.deleteSummary}
              data-testid="mindmap-summary-delete"
              onClick={() =>
                deleteMindMapSelection(mindmapPath, {
                  summaryIds: [selectedSingleSummary.id],
                })
              }
              className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-semibold cursor-pointer flex items-center gap-1"
            >
              <Trash2 className="w-3 h-3" />
              <span>{m.mmCanvas.deleteSummary}</span>
            </button>
          )}
          {selectedSingleNode && (
            <>
              {MINDMAP_INNER_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                <button
                  key={sw.label}
                  type="button"
                  title={m.mmCanvas.style(mindMapSwatchName(m, sw.label))}
                  onClick={() =>
                    updateMindMapInnerNode(mindmapPath, selectedSingleNode.id, {
                      data: {
                        backgroundColor: sw.bg,
                        borderColor: sw.border,
                        color: sw.color,
                        mindMapStyleOverrides: Array.from(
                          new Set([
                            ...(selectedSingleNode.data.mindMapStyleOverrides || []),
                            'backgroundColor',
                            'borderColor',
                            'color',
                          ])
                        ),
                      },
                    })
                  }
                  style={{ backgroundColor: sw.bg, borderColor: sw.border }}
                  className="w-4 h-4 rounded border cursor-pointer hover:scale-110 transition"
                />
              ))}
              {selectedSingleNode.type === 'shape' && (
                <div className="relative">
                  <button
                    type="button"
                    title={m.mmCanvas.changeShape}
                    data-testid={`mindmap-inner-shape-btn-${currentMindMapId}`}
                    onClick={() => setShowInnerShapePicker((p) => !p)}
                    className="px-1.5 py-0.5 rounded text-[10px] hover:bg-slate-500/20 cursor-pointer capitalize"
                  >
                    {selectedSingleNode.data.shapeType || 'rounded'}
                  </button>
                  {showInnerShapePicker && (
                    <div
                      data-mindmap-transient="true"
                      className={`absolute top-full right-0 mt-1 p-1.5 w-36 rounded-xl border shadow-xl grid grid-cols-2 gap-1 z-50 ${
                        isDark
                          ? 'bg-slate-900 border-slate-700 text-slate-200'
                          : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    >
                      {MINDMAP_SHAPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.shape}
                          type="button"
                          onClick={() => {
                            updateMindMapInnerNode(mindmapPath, selectedSingleNode.id, {
                              data: { shapeType: opt.shape },
                            });
                            setShowInnerShapePicker(false);
                          }}
                          className={`px-1.5 py-1 rounded text-[10px] text-left cursor-pointer ${
                            (selectedSingleNode.data.shapeType || 'rounded') === opt.shape
                              ? 'bg-cyan-500/20 text-cyan-400 font-semibold'
                              : 'hover:bg-slate-500/15'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {(selectedSingleNode.type === 'shape' || selectedSingleNode.type === 'text') && (() => {
                const singleNodeResolved = resolveNodeStyle(selectedSingleNode.data, {
                  fontSize: selectedSingleNode.data.isSummaryNode ? 13 : 14,
                  textAlign: 'center',
                  verticalAlign: 'middle',
                });
                const singleNodeTextColor =
                  selectedSingleNode.data.color || (isDark ? '#f8fafc' : '#0f172a');
                return (
                  <>
                    <div className="relative" data-mindmap-transient="true">
                      <button
                        type="button"
                        title={m.mmCanvas.textStyle}
                        data-testid="mindmap-inner-style-text"
                        onClick={() => setShowInnerTextStyleMenu((v) => !v)}
                        className={`p-1 rounded flex items-center gap-1 cursor-pointer transition ${
                          showInnerTextStyleMenu
                            ? 'bg-cyan-500/20 text-cyan-400'
                            : isDark
                            ? 'hover:bg-slate-800 text-slate-300'
                            : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Type className="w-3.5 h-3.5" />
                        <span
                          className="w-2.5 h-1 rounded-full"
                          style={{ backgroundColor: singleNodeTextColor }}
                        />
                      </button>
                      {showInnerTextStyleMenu && (
                        <TextStylePalette
                          color={singleNodeTextColor}
                          fontSize={singleNodeResolved.fontSize}
                          textAlign={singleNodeResolved.textAlign}
                          verticalAlign={singleNodeResolved.verticalAlign}
                          fontWeight={selectedSingleNode.data.fontWeight ?? 'normal'}
                          isDark={isDark}
                          onApplyStyle={(patch) =>
                            updateMindMapInnerNode(mindmapPath, selectedSingleNode.id, {
                              data: buildMindMapInnerTextStylePatch(
                                selectedSingleNode.data.mindMapStyleOverrides,
                                patch
                              ),
                            })
                          }
                          onClose={() => setShowInnerTextStyleMenu(false)}
                        />
                      )}
                    </div>
                    <button
                      type="button"
                      title={m.mmCanvas.toggleDashed}
                      onClick={() =>
                        updateMindMapInnerNode(mindmapPath, selectedSingleNode.id, {
                          data: {
                            borderStyle:
                              selectedSingleNode.data.borderStyle === 'dashed' ? 'solid' : 'dashed',
                          },
                        })
                      }
                      className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                        selectedSingleNode.data.borderStyle === 'dashed'
                          ? 'bg-cyan-500/20 text-cyan-400 font-semibold'
                          : 'hover:bg-slate-500/20'
                      }`}
                    >
                      {m.mmCanvas.dash}
                    </button>
                  </>
                );
              })()}
              {/* #291: regenerate / edit with AI for an Image inside this MindMap */}
              {selectedSingleNode.type === 'image' && (() => {
                const imageScope: ImageScope = { kind: 'mindmap', path: [...mindmapPath] };
                const locked = Boolean(selectedSingleNode.locked || selectedSingleNode.data.locked);
                const btn = `px-1.5 py-0.5 rounded text-[10px] font-semibold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                  isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`;
                return (
                  <>
                    {canRegenerateImage(selectedSingleNode) && (
                      <button
                        type="button"
                        disabled={locked}
                        title={locked ? m.aiImagePending.lockedTitle : m.aiImagePending.regenerateTitle}
                        data-testid="mindmap-inner-image-regenerate"
                        onClick={() => void requestRegenerateImage(imageScope, selectedSingleNode.id)}
                        className={btn}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{m.aiImagePending.regenerate}</span>
                      </button>
                    )}
                    {canEditImage(selectedSingleNode) && (
                      <button
                        type="button"
                        disabled={locked}
                        title={locked ? m.aiImagePending.lockedTitle : m.aiImageEdit.editTitle}
                        data-testid="mindmap-inner-image-edit"
                        onClick={() => openEditImageDialog({ scope: imageScope, nodeId: selectedSingleNode.id })}
                        className={btn}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>{m.aiImageEdit.edit}</span>
                      </button>
                    )}
                  </>
                );
              })()}
              <button
                type="button"
                title={selectedSingleNode.locked || selectedSingleNode.data.locked ? m.mmCanvas.unlockNode : m.mmCanvas.lockNode}
                data-testid={`mindmap-inner-lock-${selectedSingleNode.id}`}
                onClick={() => {
                  const nextLocked = !(selectedSingleNode.locked || selectedSingleNode.data.locked);
                  updateMindMapInnerNode(mindmapPath, selectedSingleNode.id, {
                    locked: nextLocked,
                    data: { locked: nextLocked },
                  });
                }}
                className={`p-1 rounded cursor-pointer ${
                  selectedSingleNode.locked || selectedSingleNode.data.locked
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'hover:bg-slate-500/20'
                }`}
              >
                {selectedSingleNode.locked || selectedSingleNode.data.locked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Unlock className="w-3.5 h-3.5" />
                )}
              </button>
            </>
          )}
          {selectedInnerNodeIds.size > 0 && (
            <button
              type="button"
              title={m.mmCanvas.deleteSelected}
              data-testid={`mindmap-inner-delete-${currentMindMapId}`}
              onClick={() =>
                deleteMindMapSelection(mindmapPath, {
                  nodeIds: Array.from(selectedInnerNodeIds),
                })
              }
              className="p-1 rounded hover:bg-rose-500/20 text-rose-500 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {selectedSingleEdge && (() => {
            const arrowStart = Boolean(selectedSingleEdge.data?.arrowStart);
            const arrowEnd = selectedSingleEdge.data?.arrowEnd !== false;
            const isSingleArrow = (arrowStart && !arrowEnd) || (!arrowStart && arrowEnd);
            const isReversed = arrowStart && !arrowEnd;
            const isBothArrows = arrowStart && arrowEnd;
            const isNoArrow = !arrowStart && !arrowEnd;
            const curLineStyle = selectedSingleEdge.data?.lineStyle || 'solid';
            const curStrokeWidth = selectedSingleEdge.data?.strokeWidth ?? 2;
            const curEdgeColor = selectedSingleEdge.data?.color || '#64748b';

            return (
              <>
                {(['smoothstep', 'bezier', 'straight'] as EdgeRoutingType[]).map((rt) => (
                  <button
                    key={rt}
                    type="button"
                    onClick={() =>
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        type: rt,
                        data: { routingType: rt },
                      })
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] capitalize cursor-pointer ${
                      (selectedSingleEdge.data?.routingType || 'smoothstep') === rt
                        ? 'bg-cyan-500 text-slate-950 font-semibold'
                        : 'hover:bg-slate-500/20'
                    }`}
                  >
                    {rt}
                  </button>
                ))}
                {selectedSingleEdge.data?.edgeKind === 'connector' && (
                  <button
                    type="button"
                    data-testid="mindmap-edge-label-placement-btn"
                    title={m.mmCanvas.cycleLabel}
                    onClick={() => {
                      const cur = selectedSingleEdge.data?.labelPlacement || 'on-line';
                      const next =
                        cur === 'on-line' ? 'above' : cur === 'above' ? 'below' : 'on-line';
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        data: { labelPlacement: next },
                      });
                    }}
                    className="px-1.5 py-0.5 rounded text-[10px] capitalize hover:bg-slate-500/20 cursor-pointer"
                  >
                    {selectedSingleEdge.data?.labelPlacement || 'on-line'}
                  </button>
                )}
                <div className="w-px h-3.5 bg-slate-500/30 mx-0.5" />
                {/* 3 Arrowhead Modes + Single-Arrow Direction Flip */}
                <button
                  type="button"
                  title={
                    isSingleArrow
                      ? isReversed
                        ? 'Single Arrow (Reversed — click to flip)'
                        : 'Single Arrow (Forward — click to flip)'
                      : 'Single Arrow'
                  }
                  data-testid="mindmap-edge-arrow-single"
                  onClick={() => {
                    if (isSingleArrow) {
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        data: { arrowStart: !arrowStart, arrowEnd: !arrowEnd },
                      });
                    } else {
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        data: { arrowStart: false, arrowEnd: true },
                      });
                    }
                  }}
                  className={`p-1 rounded cursor-pointer ${
                    isSingleArrow ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/20'
                  }`}
                >
                  {isReversed ? (
                    <ArrowLeft className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowRight className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  title={m.edgeBar.bidirectional}
                  data-testid="mindmap-edge-arrow-both"
                  onClick={() =>
                    updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                      data: { arrowStart: true, arrowEnd: true },
                    })
                  }
                  className={`p-1 rounded cursor-pointer ${
                    isBothArrows ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/20'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={m.edgeBar.noArrow}
                  data-testid="mindmap-edge-arrow-none"
                  onClick={() =>
                    updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                      data: { arrowStart: false, arrowEnd: false },
                    })
                  }
                  className={`p-1 rounded cursor-pointer ${
                    isNoArrow ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/20'
                  }`}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <div className="w-px h-3.5 bg-slate-500/30 mx-0.5" />
                {/* Line Style: Solid / Dashed / Dotted */}
                {(
                  [
                    { style: 'solid', label: m.mmCanvas.solid, title: m.mmCanvas.solidLine },
                    { style: 'dashed', label: m.mmCanvas.dash, title: m.mmCanvas.dashedLine },
                    { style: 'dotted', label: m.mmCanvas.dot, title: m.mmCanvas.dottedLine },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.style}
                    type="button"
                    title={opt.title}
                    data-testid={`mindmap-edge-style-${opt.style}`}
                    onClick={() =>
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        data: { lineStyle: opt.style },
                      })
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                      curLineStyle === opt.style
                        ? 'bg-cyan-500 text-slate-950 font-semibold'
                        : 'hover:bg-slate-500/20'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <div className="w-px h-3.5 bg-slate-500/30 mx-0.5" />
                {/* Stroke Width: Thin / Medium / Thick */}
                {[
                  { value: 1.5, label: m.edgeBar.thin, name: 'thin' },
                  { value: 2.5, label: m.edgeBar.medium, name: 'medium' },
                  { value: 4, label: m.edgeBar.thick, name: 'thick' },
                ].map((w) => (
                  <button
                    key={w.name}
                    type="button"
                    title={m.mmCanvas.strokeWidth(w.value)}
                    data-testid={`mindmap-edge-width-${w.name}`}
                    onClick={() =>
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        data: { strokeWidth: w.value },
                      })
                    }
                    className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                      Math.abs(curStrokeWidth - w.value) < 0.3
                        ? 'bg-cyan-500 text-slate-950 font-semibold'
                        : 'hover:bg-slate-500/20'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
                <div className="w-px h-3.5 bg-slate-500/30 mx-0.5" />
                {/* Stroke Colors */}
                {[
                  { value: '#64748b', name: 'slate' },
                  { value: '#6366f1', name: 'indigo' },
                  { value: '#06b6d4', name: 'cyan' },
                  { value: '#10b981', name: 'emerald' },
                  { value: '#f59e0b', name: 'amber' },
                  { value: '#f43f5e', name: 'rose' },
                ].map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    title={m.mmCanvas.color(colorName(m, c.name.charAt(0).toUpperCase() + c.name.slice(1)))}
                    data-testid={`mindmap-edge-color-${c.name}`}
                    onClick={() =>
                      updateMindMapInnerEdge(mindmapPath, selectedSingleEdge.id, {
                        data: { color: c.value },
                      })
                    }
                    style={{ backgroundColor: c.value }}
                    className={`w-3.5 h-3.5 rounded-full border cursor-pointer hover:scale-110 transition ${
                      curEdgeColor === c.value ? 'ring-2 ring-cyan-400 border-white' : 'border-slate-400/50'
                    }`}
                  />
                ))}
                <button
                  type="button"
                  title={m.mmCanvas.deleteEdge}
                  onClick={() =>
                    deleteMindMapSelection(mindmapPath, {
                      edgeIds: Array.from(selectedInnerEdgeIds),
                    })
                  }
                  className="p-1 rounded hover:bg-rose-500/20 text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            );
          })()}
        </div>
      )}

      {/* MindMap Internal Multi-Type Creation Toolbar */}
      {showInnerToolbar && (
        <div
          data-testid={`mindmap-inner-toolbar-${currentMindMapId}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className={`absolute bottom-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1 rounded-xl border shadow-lg backdrop-blur-md ${
            isDark
              ? 'bg-slate-900/90 border-slate-700 text-slate-200'
              : 'bg-white/95 border-slate-200 text-slate-700'
          }`}
        >

          <button
            type="button"
            title={m.mmCanvas.select}
            onClick={() => {
              setInnerTool('select');
              setConnectorSourceId(null);
              setConnectorCursorWorld(null);
              setShowShapeMenu(false);
              setShowConnectorMenu(false);
            }}
            data-testid={`mindmap-tool-select-${currentMindMapId}`}
            className={`p-1.5 rounded-lg cursor-pointer transition ${
              innerTool === 'select' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={m.mmCanvas.addText}
            onClick={() => executeToolbarNodeTool('text')}
            onDoubleClick={() =>
              spawnToolObjectAtWorld('text', { x: 220, y: 120 })
            }
            data-testid={`mindmap-tool-text-${currentMindMapId}`}
            className={`p-1.5 rounded-lg cursor-pointer transition ${
              innerTool === 'text' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
          </button>

          <div className="relative">
            <button
              type="button"
              title={m.mmCanvas.addShape}
              onClick={() => {
                setShowConnectorMenu(false);
                if (selectedInnerNodeIds.size !== 1) {
                  setInnerTool('shape');
                }
                setShowShapeMenu((p) => !p);
              }}
              onDoubleClick={() =>
                spawnToolObjectAtWorld('shape', { x: 240, y: 140 })
              }
              data-testid={`mindmap-tool-shape-${currentMindMapId}`}
              className={`p-1.5 rounded-lg cursor-pointer transition ${
                innerTool === 'shape' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
              }`}
            >
              <Square className="w-3.5 h-3.5" />
            </button>
            {showShapeMenu && (
              <div
                data-mindmap-transient="true"
                className={`absolute bottom-full left-0 mb-1.5 p-1.5 w-36 rounded-xl border shadow-xl grid grid-cols-2 gap-1 ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-slate-200'
                    : 'bg-white border-slate-200 text-slate-800'
                }`}
              >
                {MINDMAP_SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.shape}
                    type="button"
                    data-testid={`mindmap-shape-option-${opt.shape}`}
                    onClick={() => {
                      setSelectedInnerShape(opt.shape);
                      executeToolbarNodeTool('shape', opt.shape);
                      setShowShapeMenu(false);
                    }}
                    className={`px-1.5 py-1 rounded text-[10px] text-left cursor-pointer ${
                      selectedInnerShape === opt.shape
                        ? 'bg-cyan-500/20 text-cyan-400 font-semibold'
                        : 'hover:bg-slate-500/15'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative">
            {(() => {
              const ActiveConnOpt =
                CONNECTOR_OPTIONS.find((o) => o.type === selectedConnectorType) ||
                CONNECTOR_OPTIONS[0];
              const ActiveConnIcon = ActiveConnOpt.icon;
              return (
                <button
                  type="button"
                  title={m.mmCanvas.connectorHint(ActiveConnOpt.label)}
                  onClick={() => {
                    setShowShapeMenu(false);
                    setShowConnectorMenu((p) => !p);
                    setInnerTool('connect');
                    setConnectorSourceId(null);
                    setConnectorCursorWorld(null);
                  }}
                  data-testid={`mindmap-tool-connect-${currentMindMapId}`}
                  className={`p-1.5 rounded-lg cursor-pointer transition ${
                    innerTool === 'connect' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
                  }`}
                >
                  <ActiveConnIcon className="w-3.5 h-3.5" />
                </button>
              );
            })()}
            {showConnectorMenu && (
              <div
                data-mindmap-transient="true"
                data-testid={`mindmap-connector-sub-selector-${currentMindMapId}`}
                className={`absolute bottom-full left-0 mb-1.5 p-1 rounded-xl border shadow-xl flex items-center gap-1 ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-slate-200'
                    : 'bg-white border-slate-200 text-slate-800'
                }`}
              >
                {CONNECTOR_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = selectedConnectorType === opt.type;
                  return (
                    <button
                      key={opt.type}
                      type="button"
                      data-testid={`mindmap-connector-option-${opt.type}`}
                      onClick={() => {
                        setSelectedConnectorType(opt.type);
                        setInnerTool('connect');
                        setConnectorSourceId(null);
                        setConnectorCursorWorld(null);
                        setShowConnectorMenu(false);
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-cyan-500/20 text-cyan-400 font-semibold'
                          : 'hover:bg-slate-500/15'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            title={m.mmCanvas.addImage}
            onClick={() => executeToolbarNodeTool('image')}
            onDoubleClick={() =>
              spawnToolObjectAtWorld('image', { x: 260, y: 160 })
            }
            data-testid={`mindmap-tool-image-${currentMindMapId}`}
            className={`p-1.5 rounded-lg cursor-pointer transition ${
              innerTool === 'image' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={m.mmCanvas.nestedDiagram}
            onClick={() => setInnerTool('diagram')}
            onDoubleClick={() =>
              spawnToolObjectAtWorld('diagram', { x: 260, y: 160 })
            }
            data-testid={`mindmap-tool-diagram-${currentMindMapId}`}
            className={`p-1.5 rounded-lg cursor-pointer transition ${
              innerTool === 'diagram' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={m.mmCanvas.nestedMindMap}
            onClick={() => setInnerTool('mindmap')}
            onDoubleClick={() =>
              spawnToolObjectAtWorld('mindmap', { x: 300, y: 180 })
            }
            data-testid={`mindmap-tool-mindmap-${currentMindMapId}`}
            className={`p-1.5 rounded-lg cursor-pointer transition ${
              innerTool === 'mindmap' ? 'bg-cyan-500 text-slate-950' : 'hover:bg-slate-500/15'
            }`}
          >
            <RadialMindMapIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            title={m.mmCanvas.addRoot}
            onClick={() => {
              const rect = viewportRef.current?.getBoundingClientRect();
              const wp = rect
                ? clientPointToMindMapWorld(
                    rect.left + rect.width * 0.5,
                    rect.top + rect.height * 0.72,
                    rect,
                    frameWidth,
                    frameHeight,
                    doc.viewport
                  )
                : { x: 180, y: 240 };
              const rid = addMindMapInnerNode(mindmapPath, {
                type: 'shape',
                position: { x: Math.round(wp.x - 78), y: Math.round(wp.y - 24) },
                label: messages().mmCanvas.newRoot,
                isFloating: true,
                isMindMapRoot: true,
                isMainRoot: false,
              });
              if (rid) selectInnerNode(rid);
            }}
            data-testid={`mindmap-tool-add-root-${currentMindMapId}`}
            className="px-2 py-1 rounded-lg text-[10px] font-semibold bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 cursor-pointer transition"
          >
            + Root
          </button>
        </div>
      )}

      {marqueeRect && (
        <div
          data-testid="mindmap-marquee-box"
          data-mindmap-transient="true"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
          className="pointer-events-none absolute z-40 border border-cyan-400 bg-cyan-400/15 rounded-sm"
        />
      )}
    </div>
  );
};

const HEADER_HEIGHT = 34;

export interface MindMapContainerBoxProps {
  node: NeuroNode;
  mindmapPath: string[];
  isOuterSelected: boolean;
  isDark: boolean;
  onResizeMouseDown: (e: React.MouseEvent, dir: ResizeDirection) => void;
  showPageActionBar?: boolean;
  onSelectSelf?: () => void;
  /** A selected inner Connector ends at this box: its resize handles stand down. */
  resizeSuppressed?: boolean;
}

export const MindMapContainerBox: React.FC<MindMapContainerBoxProps> = ({
  node,
  mindmapPath,
  isOuterSelected,
  isDark,
  onResizeMouseDown,
  showPageActionBar = false,
  onSelectSelf,
  resizeSuppressed = false,
}) => {
  const m = useMessages();
  const id = node.id;
  const pageConnectorEnd = useIsConnectorEndpointNode(id);
  const data = node.data || ({} as NeuroNodeData);
  const doc: MindMapDocument =
    data.mindmap || createDefaultMindMapDocument({ isDark });

  const setMindMapMode = useProjectStore((s) => s.setMindMapMode);
  const setMindMapAutoLayout = useProjectStore((s) => s.setMindMapAutoLayout);
  const setMindMapViewport = useProjectStore((s) => s.setMindMapViewport);
  const setMindMapTheme = useProjectStore((s) => s.setMindMapTheme);
  const focusMainRootInMindMap = useProjectStore((s) => s.focusMainRootInMindMap);
  const setFocusedMindMapId = useProjectStore((s) => s.setFocusedMindMapId);
  const setActiveMindMapSelection = useProjectStore((s) => s.setActiveMindMapSelection);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const setMindMapTitle = useProjectStore((s) => s.setMindMapTitle);
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);
  const activeMindMapSelection = useProjectStore((s) => s.activeMindMapSelection);
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);

  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [titleDraft, setTitleDraft] = useState(data.title || data.label || messages().defaults.untitled);
  const titleInputRef = useRef<HTMLInputElement>(null);

  const editingActive = isEditingTitle || isEditingStore;

  useEffect(() => {
    if (!editingActive) {
      setTitleDraft(data.title || data.label || messages().defaults.untitled);
    }
  }, [data.title, data.label, editingActive]);

  useEffect(() => {
    if (editingActive && titleInputRef.current) {
      titleInputRef.current.focus({ preventScroll: true });
      titleInputRef.current.select();
    }
  }, [editingActive]);

  useEffect(() => {
    const onDismiss = () => setShowThemeMenu(false);
    window.addEventListener('creative-neuro:mindmap-dismiss-transient', onDismiss);
    return () => {
      window.removeEventListener('creative-neuro:mindmap-dismiss-transient', onDismiss);
    };
  }, []);

  const W = node.width ?? node.measured?.width ?? (mindmapPath.length > 1 ? 380 : 520);
  const H = node.height ?? node.measured?.height ?? (mindmapPath.length > 1 ? 260 : 340);
  const viewportHeight = Math.max(80, H - HEADER_HEIGHT);

  const surface = resolveMindMapSurfaceStyle(data, isDark ? 'dark' : 'light');
  const resolvedTitleStyle = resolveNodeStyle(data, {
    fontSize: 12,
    textAlign: 'left',
    verticalAlign: 'middle',
  });
  const titleColor = data.color ?? data.style?.color;
  const isLocked = Boolean(node.locked || data.locked);
  const hasInnerSelection = Boolean(
    activeMindMapSelection &&
      activeMindMapSelection.mindmapPath.join('::') === mindmapPath.join('::') &&
      (activeMindMapSelection.nodeIds.length > 0 ||
        activeMindMapSelection.edgeIds.length > 0 ||
        activeMindMapSelection.summaryIds.length > 0 ||
        activeMindMapSelection.boundaryIds.length > 0)
  );

  const commitTitle = () => {
    if (!editingActive) return;
    const trimmed = titleDraft.trim() || messages().defaults.untitled;
    setIsEditingTitle(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    setMindMapTitle(mindmapPath, trimmed);
  };

  const handleHeaderMouseDown = () => {
    if (onSelectSelf) {
      onSelectSelf();
    } else if (mindmapPath.length === 1) {
      setActiveMindMapSelection(null);
      if (useProjectStore.getState().selectionFilter.diagram ?? true) {
        setSelectedNodes([id]);
      }
    }
  };

  const handleFitView = (e: React.MouseEvent) => {
    e.stopPropagation();
    const fitVp = computeMindMapViewportForFit(doc.nodes, W, viewportHeight, 24);
    setMindMapViewport(mindmapPath, fitVp);
  };

  const handleToggleMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMindMapMode(mindmapPath, doc.mode === 'reading' ? 'editing' : 'reading');
  };

  const handleBackToMain = (e: React.MouseEvent) => {
    e.stopPropagation();
    focusMainRootInMindMap(mindmapPath, W, viewportHeight);
  };

  const handleEnterFocus = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFocusedMindMapId(id, mindmapPath);
  };

  return (
    <div
      data-testid={`mindmap-node-${id}`}
      data-mindmap-container="true"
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
        testIdPrefix="mindmap"
        onResizeMouseDown={onResizeMouseDown}
        disabled={isLocked || resizeSuppressed || pageConnectorEnd}
      />

      {showPageActionBar &&
        isOuterSelected &&
        selectedNodeCount <= 1 &&
        !hasInnerSelection && <NodeFloatingActionBar nodeId={id} />}

      <div
        data-testid={`mindmap-header-${id}`}
        onMouseDown={handleHeaderMouseDown}
        className={`mindmap-drag-handle h-[34px] shrink-0 px-2.5 flex items-center justify-between gap-2 rounded-t-2xl cursor-grab active:cursor-grabbing transition-opacity ${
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
          style={{ alignItems: verticalAlignToFlex(resolvedTitleStyle.verticalAlign) }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!isLocked) {
              setIsEditingTitle(true);
            }
          }}
        >
          <RadialMindMapIcon className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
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
              data-testid={`mindmap-title-input-${id}`}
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
              data-testid={`mindmap-title-${id}`}
              style={{
                fontSize: resolvedTitleStyle.fontSize,
                textAlign: resolvedTitleStyle.textAlign,
                ...(titleColor ? { color: titleColor } : {}),
              }}
              className="text-xs font-semibold truncate flex-1 min-w-0"
            >
              {data.title || data.label || messages().defaults.untitled}
            </span>
          )}
        </div>

        <div className="nodrag nopan flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMindMapAutoLayout(mindmapPath, !doc.autoLayout);
            }}
            data-testid={`mindmap-autolayout-toggle-${id}`}
            title={doc.autoLayout ? m.mmCanvas.autoOn : m.mmCanvas.autoOff}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-1 cursor-pointer transition ${
              doc.autoLayout
                ? 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/40'
                : isDark
                ? 'hover:bg-slate-800 text-slate-400'
                : 'hover:bg-slate-200/80 text-slate-500'
            }`}
          >
            <LayoutGrid className="w-3 h-3" />
            <span>{m.mmCanvas.auto}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMode}
            data-testid={`mindmap-mode-toggle-${id}`}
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
                <span>{m.mmCanvas.reading}</span>
              </>
            ) : (
              <>
                <Edit3 className="w-3 h-3" />
                <span>{m.mmCanvas.edit}</span>
              </>
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowThemeMenu((p) => !p);
              }}
              data-testid={`mindmap-theme-toggle-${id}`}
              title={m.mmCanvas.theme}
              className={`p-1 rounded cursor-pointer transition ${
                isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-200/80 text-slate-600'
              }`}
            >
              <Palette className="w-3 h-3" />
            </button>
            {showThemeMenu && (
              <div
                data-mindmap-transient="true"
                className="absolute right-0 top-full mt-1 z-50"
              >
                <MindMapThemeMenu
                  doc={doc}
                  isDark={isDark}
                  onSelectTheme={(theme) => setMindMapTheme(mindmapPath, theme)}
                  onClose={() => setShowThemeMenu(false)}
                />
              </div>
            )}
          </div>

          {doc.mainRootId && (
            <button
              type="button"
              onClick={handleBackToMain}
              data-testid={`mindmap-back-to-main-${id}`}
              title={m.mmCanvas.backToMain}
              className={`p-1 rounded cursor-pointer transition ${
                isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-200/80 text-slate-600'
              }`}
            >
              <Crosshair className="w-3 h-3" />
            </button>
          )}

          <button
            type="button"
            onClick={handleFitView}
            data-testid={`mindmap-fit-${id}`}
            title={m.mmCanvas.fitContent}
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
            data-testid={`mindmap-focus-${id}`}
            title={m.mmCanvas.focusEditing}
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

      <div className="nodrag nopan flex-1 min-h-0 overflow-hidden rounded-b-2xl">
        <MindMapViewportCanvas
          mindmapPath={mindmapPath}
          doc={doc}
          frameWidth={W}
          frameHeight={viewportHeight}
          isDark={isDark}
          isOuterSelected={isOuterSelected}
        />
      </div>
    </div>
  );
};

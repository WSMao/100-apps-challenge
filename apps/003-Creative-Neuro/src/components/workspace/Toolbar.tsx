/**
 * Creative-Neuro Phase 1 All-in-One Web MVP
 * Left Floating Tool Mode Sidebar & Shape Sub-Selector (Toolbar)
 *
 * Modes:
 * - `select` (V): Pointer selection & drag
 * - `shape` (R): Geometric flowchart/mindmap shape node + Shape Sub-Selector
 * - `text` (T): Standalone auto-resizing text block
 * - `connect` (C): Smart JumpConnector edge drawing
 * - `draw` (P): Freehand vector doodle (`perfect-freehand`)
 * - `frame` (F): Grouping container FrameNode
 * - `diagram` (D): Dual-Mode Mermaid DiagramNode card
 */

import React, { useState, useRef, useEffect } from 'react';
import {
  MousePointer2,
  Square,
  Type,
  Spline,
  PenTool,
  Frame,
  Circle,
  Diamond,
  Database,
  Hexagon,
  RectangleHorizontal,
  Pill,
  Columns3,
  Plus,
  GitCommit,
  CornerDownRight,
  Minus,
  Check,
  X,
  Image as ImageIcon,
  Workflow,
  Sparkles,
} from 'lucide-react';
import { RadialMindMapIcon } from '../icons/RadialMindMapIcon.tsx';
import type { EdgeRoutingType, ShapeType, ToolMode, SelectionFilter } from '../../types/index.ts';
import {
  createStandaloneMindMapPayload,
  createStandaloneDiagramPayload,
  isToolAllowedInPureMermaidMode,
  resolveActiveEditingDiagramPath,
  resolveDiagramByPath,
} from '../../engine/index.ts';
import { useProjectStore } from '../../store/projectStore.ts';
import { importImageFileAsNode, isImageFile } from '../../utils/imageImport.ts';
import { messages, useMessages } from '../../i18n/index.ts';
import { openGenerateImageDialog } from '../aiImage/generateImageDialogState.ts';

export interface ToolbarProps {
  activeShapeType?: ShapeType;
  onShapeTypeChange?: (shape: ShapeType) => void;
  initialOpenMenu?: 'shape' | 'connect' | 'select';
  className?: string;
}

interface ToolItemConfig {
  mode: ToolMode;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const TOOL_ITEMS: ToolItemConfig[] = [
  { mode: 'select', get label() { return messages().tools.select; }, shortcut: 'V', icon: MousePointer2 },
  { mode: 'shape', get label() { return messages().tools.shape; }, shortcut: 'R', icon: Square },
  { mode: 'line', get label() { return messages().tools.line; }, shortcut: 'L', icon: Minus },
  { mode: 'text', get label() { return messages().tools.text; }, shortcut: 'T', icon: Type },
  { mode: 'connect', get label() { return messages().tools.connect; }, shortcut: 'C', icon: Spline },
  { mode: 'draw', get label() { return messages().tools.draw; }, shortcut: 'P', icon: PenTool },
  { mode: 'frame', get label() { return messages().tools.frame; }, shortcut: 'F', icon: Frame },
  { mode: 'diagram', get label() { return messages().tools.diagram; }, shortcut: 'D', icon: Workflow },
  { mode: 'mindmap', get label() { return messages().tools.mindmap; }, shortcut: 'M', icon: RadialMindMapIcon },
  { mode: 'image', get label() { return messages().tools.image; }, shortcut: 'I', icon: ImageIcon },
];

interface ShapeOptionConfig {
  shape: ShapeType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const SHAPE_OPTIONS: ShapeOptionConfig[] = [
  { shape: 'rectangle', get label() { return messages().shapes.rectangle; }, icon: Square },
  { shape: 'rounded', get label() { return messages().shapes.rounded; }, icon: RectangleHorizontal },
  { shape: 'diamond', get label() { return messages().shapes.diamond; }, icon: Diamond },
  { shape: 'circle', get label() { return messages().shapes.circle; }, icon: Circle },
  { shape: 'cylinder', get label() { return messages().shapes.cylinder; }, icon: Database },
  { shape: 'hexagon', get label() { return messages().shapes.hexagon; }, icon: Hexagon },
  { shape: 'pill', get label() { return messages().shapes.pill; }, icon: Pill },
  { shape: 'subroutine', get label() { return messages().shapes.subroutine; }, icon: Columns3 },
];

export interface ConnectorOptionConfig {
  type: EdgeRoutingType;
  label: string;
  tag: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const CONNECTOR_OPTIONS: ConnectorOptionConfig[] = [
  {
    type: 'smoothstep',
    get label() { return messages().connectorTypes.smoothstep; },
    get tag() { return messages().connectorTypes.smoothstep; },
    icon: CornerDownRight,
  },
  {
    type: 'bezier',
    get label() { return messages().connectorTypes.bezier; },
    get tag() { return messages().connectorTypes.bezier; },
    icon: Spline,
  },
  {
    type: 'straight',
    get label() { return messages().connectorTypes.straight; },
    get tag() { return messages().connectorTypes.straight; },
    icon: Minus,
  },
];

const CONNECTOR_ICON_MAP: Record<EdgeRoutingType, React.ComponentType<{ className?: string }>> = {
  smoothstep: CornerDownRight,
  bezier: Spline,
  straight: Minus,
};

const FILTER_ITEMS: { key: keyof SelectionFilter; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'shape', get label() { return messages().toolbar.filterShapes; }, icon: Square },
  { key: 'edge', get label() { return messages().toolbar.filterEdges; }, icon: Spline },
  { key: 'text', get label() { return messages().toolbar.filterText; }, icon: Type },
  { key: 'frame', get label() { return messages().toolbar.filterFrames; }, icon: Frame },
  { key: 'diagram', get label() { return messages().toolbar.filterDiagrams; }, icon: Workflow },
  { key: 'image', get label() { return messages().toolbar.filterImages; }, icon: ImageIcon },
];

export const Toolbar: React.FC<ToolbarProps> = ({
  activeShapeType: controlledShape,
  onShapeTypeChange,
  initialOpenMenu,
  className = '',
}) => {
  const toolMode = useProjectStore((s) => s.toolMode);
  const m = useMessages();
  const setToolMode = useProjectStore((s) => s.setToolMode);
  const addNode = useProjectStore((s) => s.addNode);
  const addDiagramInnerNode = useProjectStore((s) => s.addDiagramInnerNode);
  const setSelectedNodes = useProjectStore((s) => s.setSelectedNodes);
  const storeNodes = useProjectStore((s) => s.nodes);
  const storeSelectedNodeIds = useProjectStore((s) => s.selectedNodeIds);
  const storeFocusedDiagramId = useProjectStore((s) => s.focusedDiagramId);
  const storeFocusedDiagramPath = useProjectStore((s) => s.focusedDiagramPath);
  const storeActiveDiagramSelection = useProjectStore((s) => s.activeDiagramSelection);
  const ssrState = typeof window === 'undefined' ? useProjectStore.getState() : null;
  const activeDiagramPath = resolveActiveEditingDiagramPath({
    nodes: ssrState ? ssrState.nodes : storeNodes,
    selectedNodeIds: ssrState ? ssrState.selectedNodeIds : storeSelectedNodeIds,
    focusedDiagramId: ssrState ? ssrState.focusedDiagramId : storeFocusedDiagramId,
    focusedDiagramPath: ssrState ? ssrState.focusedDiagramPath : storeFocusedDiagramPath,
    activeDiagramSelection: ssrState
      ? ssrState.activeDiagramSelection
      : storeActiveDiagramSelection,
  });
  const activeDiagramTargetId = activeDiagramPath
    ? activeDiagramPath[activeDiagramPath.length - 1]
    : '';
  const activeDiagramDoc = activeDiagramPath
    ? resolveDiagramByPath(
        ssrState ? ssrState.nodes : storeNodes,
        activeDiagramPath
      )?.doc ?? null
    : null;
  const isPureMermaidActive = Boolean(activeDiagramDoc?.pureMermaidMode);
  const activeMermaidType = activeDiagramDoc?.mermaidType || 'flowchart';
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';
  const defaultEdgeRoutingType = useProjectStore((s) => s.defaultEdgeRoutingType || 'smoothstep');
  const setDefaultEdgeRoutingType = useProjectStore((s) => s.setDefaultEdgeRoutingType);
  const lastCreatedShapeType = useProjectStore((s) => s.lastCreatedShapeType || 'rounded');
  const selectionFilter = useProjectStore((s) => s.selectionFilter);
  const toggleSelectionFilterItem = useProjectStore((s) => s.toggleSelectionFilterItem);
  const resetSelectionFilter = useProjectStore((s) => s.resetSelectionFilter);
  const clearSelectionFilter = useProjectStore((s) => s.clearSelectionFilter);

  const toolbarRef = useRef<HTMLElement | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const shapeCloseTimerRef = useRef<number | null>(null);
  const connectorCloseTimerRef = useRef<number | null>(null);

  const [showShapeMenu, setShowShapeMenu] = useState<boolean>(initialOpenMenu === 'shape');
  const [showConnectorMenu, setShowConnectorMenu] = useState<boolean>(initialOpenMenu === 'connect');
  const [showSelectFilterMenu, setShowSelectFilterMenu] = useState<boolean>(initialOpenMenu === 'select');

  useEffect(() => {
    return () => {
      if (shapeCloseTimerRef.current !== null) {
        window.clearTimeout(shapeCloseTimerRef.current);
      }
      if (connectorCloseTimerRef.current !== null) {
        window.clearTimeout(connectorCloseTimerRef.current);
      }
    };
  }, []);

  const clearShapeCloseTimer = () => {
    if (shapeCloseTimerRef.current !== null) {
      window.clearTimeout(shapeCloseTimerRef.current);
      shapeCloseTimerRef.current = null;
    }
  };

  const clearConnectorCloseTimer = () => {
    if (connectorCloseTimerRef.current !== null) {
      window.clearTimeout(connectorCloseTimerRef.current);
      connectorCloseTimerRef.current = null;
    }
  };

  const openShapeMenuOnHover = () => {
    clearShapeCloseTimer();
    clearConnectorCloseTimer();
    setShowShapeMenu(true);
    setShowConnectorMenu(false);
    setShowSelectFilterMenu(false);
  };

  const scheduleCloseShapeMenu = () => {
    clearShapeCloseTimer();
    shapeCloseTimerRef.current = window.setTimeout(() => {
      setShowShapeMenu(false);
      shapeCloseTimerRef.current = null;
    }, 180);
  };

  const openConnectorMenuOnHover = () => {
    clearConnectorCloseTimer();
    clearShapeCloseTimer();
    setShowConnectorMenu(true);
    setShowShapeMenu(false);
    setShowSelectFilterMenu(false);
  };

  const scheduleCloseConnectorMenu = () => {
    clearConnectorCloseTimer();
    connectorCloseTimerRef.current = window.setTimeout(() => {
      setShowConnectorMenu(false);
      connectorCloseTimerRef.current = null;
    }, 180);
  };

  // Close all submenus when clicking outside of the toolbar
  useEffect(() => {
    if (!showSelectFilterMenu && !showShapeMenu && !showConnectorMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as HTMLElement)) {
        setShowSelectFilterMenu(false);
        setShowShapeMenu(false);
        setShowConnectorMenu(false);
      }
    };

    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [showSelectFilterMenu, showShapeMenu, showConnectorMenu]);

  const selectedShape = controlledShape ?? lastCreatedShapeType;
  const isAnyFilterDisabled = Object.values(selectionFilter).some((v) => !v);

  const handleSelectTool = (mode: ToolMode) => {
    if (isPureMermaidActive && !isToolAllowedInPureMermaidMode(mode, activeMermaidType)) {
      return;
    }
    setToolMode(mode);
    if (mode === 'select') {
      setShowSelectFilterMenu((prev) => !prev);
      setShowShapeMenu(false);
      setShowConnectorMenu(false);
    } else if (mode === 'shape') {
      clearShapeCloseTimer();
      setShowShapeMenu(true);
      setShowConnectorMenu(false);
      setShowSelectFilterMenu(false);
    } else if (mode === 'connect') {
      setShowConnectorMenu((prev) => !prev);
      setShowShapeMenu(false);
      setShowSelectFilterMenu(false);
    } else {
      setShowShapeMenu(false);
      setShowConnectorMenu(false);
      setShowSelectFilterMenu(false);
    }
  };

  const handleSelectShape = (shape: ShapeType) => {
    onShapeTypeChange?.(shape);
    useProjectStore.setState({
      lastCreatedNodeType: 'shape',
      lastCreatedShapeType: shape,
    });
    setToolMode('shape');
  };

  const handleQuickSpawnNode = (mode: ToolMode, shapeOverride?: ShapeType) => {
    const offset = Math.floor(Math.random() * 60);
    const currentState = useProjectStore.getState();
    const spawnTargetPath = resolveActiveEditingDiagramPath(currentState);
    if (spawnTargetPath) {
      const targetDoc = resolveDiagramByPath(currentState.nodes, spawnTargetPath)?.doc;
      if (
        targetDoc?.pureMermaidMode &&
        !isToolAllowedInPureMermaidMode(mode, targetDoc.mermaidType || 'flowchart')
      ) {
        return;
      }
    }
    const insertNode = (
      payload: Parameters<typeof addNode>[0]
    ) => {
      if (spawnTargetPath) {
        addDiagramInnerNode(spawnTargetPath, payload);
      } else {
        const newId = addNode(payload);
        setSelectedNodes([newId]);
      }
    };

    if (mode === 'shape') {
      const targetShape = shapeOverride || selectedShape;
      insertNode({
        type: 'shape',
        position: { x: 260 + offset, y: 200 + offset },
        width: targetShape === 'diamond' ? 150 : 160,
        height: targetShape === 'diamond' ? 90 : 60,
        locked: false,
        data: {
          label: `${targetShape.charAt(0).toUpperCase() + targetShape.slice(1)} Node`,
          shapeType: targetShape,
          locked: false,
        },
      });
    } else if (mode === 'line') {
      insertNode({
        type: 'line',
        position: { x: 260 + offset, y: 200 + offset },
        width: 160,
        height: 32,
        locked: false,
        data: {
          label: '',
          locked: false,
          backgroundColor: 'transparent',
          borderWidth: 2,
          rotation: 0,
          arrowStart: false,
          arrowEnd: false,
          arrowSize: 10,
        },
      });
    } else if (mode === 'text') {
      insertNode({
        type: 'text',
        position: { x: 280 + offset, y: 220 + offset },
        width: 200,
        height: 60,
        locked: false,
        data: {
          label: messages().defaults.textNote,
          locked: false,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          borderWidth: 0,
        },
      });
    } else if (mode === 'frame') {
      insertNode({
        type: 'frame',
        position: { x: 220 + offset, y: 160 + offset },
        width: 360,
        height: 260,
        locked: false,
        data: {
          label: messages().defaults.frameTitle,
          title: messages().defaults.frameTitle,
          collapsed: false,
          direction: 'TB',
          locked: false,
        },
      });
    } else if (mode === 'diagram') {
      const isDarkMode = useProjectStore.getState().themeMode === 'dark';
      insertNode(
        createStandaloneDiagramPayload(
          { x: 240 + offset, y: 180 + offset },
          isDarkMode
        )
      );
    } else if (mode === 'mindmap') {
      const isDarkMode = useProjectStore.getState().themeMode === 'dark';
      insertNode(
        createStandaloneMindMapPayload(
          { x: 200 + offset, y: 140 + offset },
          isDarkMode
        )
      );
    }
  };

  return (
    <aside
      ref={toolbarRef}
      className={`relative z-20 flex flex-col items-center py-3 px-2 gap-1.5 backdrop-blur-md select-none shrink-0 transition-colors duration-200 border-r ${
        isDark
          ? 'bg-slate-900/95 border-slate-800 text-slate-100'
          : 'bg-white/95 border-slate-200 text-slate-800 shadow-sm'
      } ${className}`}
      aria-label={m.toolbar.sidebar}
      data-testid="workspace-toolbar"
      data-active-diagram-target={activeDiagramTargetId}
      data-active-shape={selectedShape}
    >
      {TOOL_ITEMS.map(({ mode, label, shortcut, icon: Icon }) => {
        const isActive = toolMode === mode;
        const isPureDisabled =
          isPureMermaidActive &&
          !isToolAllowedInPureMermaidMode(mode, activeMermaidType);
        const DynamicIcon =
          mode === 'connect'
            ? CONNECTOR_ICON_MAP[defaultEdgeRoutingType] || Icon
            : Icon;
        const buttonTitle = isPureDisabled
          ? m.toolbar.disabledInPure(label, shortcut, activeMermaidType)
          : mode === 'connect'
          ? m.toolbar.connectorTool(shortcut, m.connectorTypes[defaultEdgeRoutingType])
          : m.toolbar.quickInsertHint(label, shortcut);

        return (
          <button
            key={mode}
            type="button"
            disabled={isPureDisabled}
            aria-disabled={isPureDisabled}
            data-pure-mermaid-disabled={isPureDisabled ? 'true' : 'false'}
            onClick={() => handleSelectTool(mode)}
            onDoubleClick={() => handleQuickSpawnNode(mode)}
            onMouseEnter={
              isPureDisabled
                ? undefined
                : mode === 'shape'
                ? openShapeMenuOnHover
                : mode === 'connect'
                ? openConnectorMenuOnHover
                : undefined
            }
            onMouseLeave={
              isPureDisabled
                ? undefined
                : mode === 'shape'
                ? scheduleCloseShapeMenu
                : mode === 'connect'
                ? scheduleCloseConnectorMenu
                : undefined
            }
            title={buttonTitle}
            aria-label={`${label} (${shortcut})`}
            aria-pressed={isActive}
            className={`group relative w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
              isActive
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/25'
                : isDark
                ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
            }`}
            data-testid={`tool-btn-${mode}`}
          >
            <DynamicIcon className="w-4 h-4" />
            {mode === 'select' && isAnyFilterDisabled && (
              <span
                className="absolute top-1 right-1 w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(6,182,212,0.8)]"
                title={m.toolbar.filterApplied}
              />
            )}
            <span
              className={`absolute bottom-0.5 right-1 text-[9px] font-bold leading-none ${
                isActive
                  ? 'text-indigo-200'
                  : isDark
                  ? 'text-slate-500 group-hover:text-slate-400'
                  : 'text-slate-400 group-hover:text-slate-600'
              }`}
            >
              {shortcut}
            </span>
          </button>
        );
      })}

      {/* Divider */}
      <div className={`w-6 h-px my-1 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* Quick Spawn Active Shape Button */}
      <button
        type="button"
        disabled={
          isPureMermaidActive &&
          !isToolAllowedInPureMermaidMode('shape', activeMermaidType)
        }
        onClick={() => handleQuickSpawnNode('shape', selectedShape)}
        title={m.toolbar.quickInsertShape(SHAPE_OPTIONS.find((o) => o.shape === selectedShape)?.label ?? selectedShape)}
        aria-label={m.toolbar.quickInsertShape(SHAPE_OPTIONS.find((o) => o.shape === selectedShape)?.label ?? selectedShape)}
        className="w-10 h-10 rounded-xl flex items-center justify-center text-emerald-500 hover:text-white bg-emerald-500/10 hover:bg-emerald-600 border border-emerald-500/25 transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        data-testid="quick-spawn-shape-btn"
      >
        <Plus className="w-4 h-4" />
      </button>

      {/* #292 Generate an image with AI (an action that opens the dialog, not a tool mode) */}
      <button
        type="button"
        onClick={() => openGenerateImageDialog()}
        title={m.aiImage.generateTitle}
        aria-label={m.aiImage.generate}
        className={`w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
          isDark ? 'text-indigo-300 hover:text-white hover:bg-indigo-600' : 'text-indigo-600 hover:text-white hover:bg-indigo-600'
        }`}
        data-testid="toolbar-generate-image"
      >
        <Sparkles className="w-4 h-4" />
      </button>

      {/* Hidden File Picker for Image Asset Import */}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        data-testid="toolbar-image-file-input"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []).filter(isImageFile);
          const store = useProjectStore.getState();
          for (let i = 0; i < files.length; i++) {
            await importImageFileAsNode(
              files[i],
              { x: 260 + i * 32, y: 200 + i * 32 },
              store
            );
          }
          if (files.length > 0) {
            setToolMode('select');
          }
          e.target.value = '';
        }}
      />

      {/* Floating Selection Filter Popover (TL-06) */}
      {showSelectFilterMenu && (
        <div
          className={`absolute left-16 top-2 w-64 p-3 rounded-2xl shadow-2xl backdrop-blur-md space-y-2 z-40 border transition-all ${
            isDark
              ? 'bg-slate-900/95 border-slate-800 text-slate-100 shadow-black/50'
              : 'bg-white/95 border-slate-200 text-slate-850 shadow-slate-300/40'
          }`}
          data-testid="selection-filter-sub-selector"
        >
          <div
            className={`px-1 py-1 flex items-center justify-between border-b mb-1 ${
              isDark ? 'border-slate-800/80' : 'border-slate-100'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {m.toolbar.selectable}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => resetSelectionFilter()}
                className="text-[10px] text-indigo-400 hover:text-indigo-300 transition cursor-pointer font-medium hover:underline"
                data-testid="selection-filter-select-all-btn"
              >
                {m.toolbar.selectAll}
              </button>
              <button
                type="button"
                onClick={() => clearSelectionFilter()}
                className="text-[10px] text-indigo-400 hover:text-indigo-300 transition cursor-pointer font-medium hover:underline"
                data-testid="selection-filter-clear-all-btn"
              >
                {m.toolbar.selectNone}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            {FILTER_ITEMS.map(({ key, label, icon: FilterIcon }) => {
              const isChecked = selectionFilter[key];
              return (
                <label
                  key={key}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs cursor-pointer transition select-none ${
                    isChecked
                      ? isDark
                        ? 'text-slate-200 hover:bg-slate-800/80'
                        : 'text-slate-700 hover:bg-slate-100'
                      : isDark
                      ? 'text-slate-500 hover:bg-slate-800/40 opacity-60'
                      : 'text-slate-400 hover:bg-slate-50 opacity-60'
                  }`}
                  data-testid={`selection-filter-option-${key}`}
                >
                  <div className="flex items-center gap-2">
                    <FilterIcon className={`w-3.5 h-3.5 ${isChecked ? 'text-indigo-400' : 'text-slate-400'}`} />
                    <span className="font-medium text-xs">{label}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleSelectionFilterItem(key)}
                    className="w-4 h-4 rounded text-indigo-600 bg-slate-800 border-slate-700 focus:ring-indigo-500 focus:ring-offset-0 cursor-pointer accent-indigo-600"
                    data-testid={`selection-filter-checkbox-${key}`}
                  />
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Shape Sub-Selector Popover */}
      {showShapeMenu && (
        <div
          onMouseEnter={openShapeMenuOnHover}
          onMouseLeave={scheduleCloseShapeMenu}
          className={`absolute left-16 top-12 w-48 p-2 rounded-2xl shadow-2xl backdrop-blur-md space-y-1 z-30 border transition-all ${
            isDark
              ? 'bg-slate-900/95 border-slate-800 text-slate-100'
              : 'bg-white/95 border-slate-200 text-slate-850 shadow-slate-300/40'
          }`}
          data-testid="shape-sub-selector"
        >
          <div className={`px-2 py-1 flex items-center justify-between border-b mb-1 ${
            isDark ? 'border-slate-800/80' : 'border-slate-100'
          }`}>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {m.toolbar.shapeType}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-0.5">
            {SHAPE_OPTIONS.map(({ shape, label, icon: ShapeIcon }) => {
              const isSelected = selectedShape === shape;
              return (
                <button
                  key={shape}
                  type="button"
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition ${
                    isSelected
                      ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 font-semibold'
                      : isDark
                      ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                  onClick={() => handleSelectShape(shape)}
                  data-testid={`shape-option-${shape}`}
                >
                  <div className="flex items-center gap-2">
                    <ShapeIcon className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{label}</span>
                  </div>
                  {isSelected && (
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Floating Connector Sub-Selector Popover (TL-05) */}
      {showConnectorMenu && (
        <div
          onMouseEnter={openConnectorMenuOnHover}
          onMouseLeave={scheduleCloseConnectorMenu}
          className={`absolute left-16 top-32 w-56 p-2 rounded-2xl shadow-2xl backdrop-blur-md space-y-1.5 z-30 border transition-all ${
            isDark
              ? 'bg-slate-900/95 border-slate-800 text-slate-100'
              : 'bg-white/95 border-slate-200 text-slate-850 shadow-slate-300/40'
          }`}
          data-testid="connector-sub-selector"
        >
          <div
            className={`px-2 py-1 flex items-center justify-between border-b mb-1 ${
              isDark ? 'border-slate-800/80' : 'border-slate-100'
            }`}
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {m.toolbar.connectorType}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-1">
            {CONNECTOR_OPTIONS.map(({ type, label, icon: ConnIcon }) => {
              const isSelected = defaultEdgeRoutingType === type;
              return (
                <div
                  key={type}
                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs cursor-pointer transition select-none ${
                    isSelected
                      ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 font-semibold'
                      : isDark
                      ? 'text-slate-300 hover:bg-slate-800 hover:text-white border border-transparent'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                  }`}
                  onClick={() => {
                    setDefaultEdgeRoutingType(type);
                    setToolMode('connect');
                  }}
                  data-testid={`connector-option-${type}`}
                >
                  <div
                    className={`p-1.5 rounded-lg shrink-0 ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : isDark
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <ConnIcon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between">
                      <span className="font-medium truncate">{label}</span>
                      {isSelected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
};

export default Toolbar;

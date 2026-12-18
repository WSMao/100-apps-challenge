/**
 * Creative-Neuro Canvas Subsystem - Custom Frame / Container Node
 * Path: src/components/canvas/nodes/FrameNode.tsx
 *
 * Implements:
 * - Visual container & subgraph grouping with editable header title
 * - Fold / Collapse toggle snapping to 180x44 summary bar and hiding child nodes
 * - Automatic ELK layout recalculation around folded/expanded frame bounds
 */

import React, { useCallback, useState, useRef, useEffect } from 'react';
import { Handle, Position, useNodes, type NodeProps } from '@xyflow/react';
import { ChevronDown, ChevronRight, Frame, Plus } from 'lucide-react';

import type { NeuroNode } from '../../../types/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import type { PlacementDirection } from '../../../engine/index.ts';
import { NodeFloatingActionBar } from '../NodeFloatingActionBar.tsx';
import { useIsConnectorEndpointNode } from './ConnectorHandles.tsx';
import { ResizeHandles, useNodeResize } from './ResizeHandles.tsx';
import { quickAddDirectionalNode } from './ShapeNode.tsx';
import { resolveNodeStyle, verticalAlignToFlex } from './nodeStyleUtils.ts';
import { spawnChildNode } from '../../workspace/ShortcutsHandler.tsx';
import { useMessages } from '../../../i18n/index.ts';

const MIN_FRAME_WIDTH = 180;
const MIN_FRAME_HEIGHT = 120;
const MAX_FRAME_WIDTH = 2400;
const MAX_FRAME_HEIGHT = 1800;

export function FrameNode({
  id,
  data: rawData,
  selected,
  width = 360,
  height = 260,
}: NodeProps) {
  const m = useMessages();
  const data = rawData as unknown as NeuroNode['data'];
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';
  const storeWidth = useProjectStore((s) => s.nodes[id]?.width);
  const storeHeight = useProjectStore((s) => s.nodes[id]?.height);
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const editingInitialValue = useProjectStore((s) => s.editingInitialValue);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);

  const [title, setTitle] = useState(data?.title || data?.label || 'Container Frame');
  const [isEditingLocal, setIsEditingLocal] = useState(false);
  const isEditing = isEditingLocal || isEditingStore;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) {
      setTitle(data?.title || data?.label || 'Container Frame');
    }
  }, [data?.title, data?.label, isEditing]);

  useEffect(() => {
    if (isEditingStore) {
      setIsEditingLocal(true);
      const currentText = data?.title || data?.label || 'Container Frame';
      const raw = currentText.trim().toLowerCase();
      const isPlaceholder = !raw || raw === 'container frame' || raw === 'container';

      if (editingInitialValue !== null && editingInitialValue !== undefined) {
        if (editingInitialValue === ' ') {
          // Space: Append from the last character!
          setTitle(isPlaceholder ? ' ' : currentText + ' ');
        } else if (editingInitialValue === '') {
          // IME composition start or clear: replace with empty string
          setTitle('');
        } else {
          // Direct type-to-edit: REPLACE content with typed character!
          setTitle(editingInitialValue);
        }
      } else if (!isEditingLocal) {
        // Explicit edit mode: keep existing title
        setTitle(currentText);
      }
    }
  }, [isEditingStore, editingInitialValue, data?.title, data?.label, isEditingLocal]);

  const isStoreSelected = useProjectStore((s) => s.selectedNodeIds.includes(id));
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const isNodeSelected = Boolean(selected || isStoreSelected);
  const isConnectorEnd = useIsConnectorEndpointNode(id);
  const isCollapsed = Boolean(data?.collapsed);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      if (document.activeElement !== inputRef.current) {
        inputRef.current.focus({ preventScroll: true });
      }
      if (editingInitialValue !== null && editingInitialValue !== undefined) {
        const len = inputRef.current.value.length;
        inputRef.current.setSelectionRange(len, len);
      } else {
        inputRef.current.select();
      }
    }
  }, [isEditing, editingInitialValue]);

  const updateNodeData = useProjectStore((s) => s.updateNodeData);

  const skipNextBlurCommitRef = useRef(false);

  const handleCommit = useCallback(() => {
    if (skipNextBlurCommitRef.current) {
      skipNextBlurCommitRef.current = false;
      return;
    }
    setIsEditingLocal(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    const currentTitle = data?.title || data?.label;
    if (title !== currentTitle) {
      updateNodeData(id, { title, label: title });
    }
  }, [id, title, data?.title, data?.label, isEditingStore, setEditingNodeId, updateNodeData]);

  const handleCancel = useCallback(() => {
    skipNextBlurCommitRef.current = true;
    setIsEditingLocal(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    setTitle(data?.title || data?.label || 'Container Frame');
    inputRef.current?.blur();
  }, [data?.title, data?.label, isEditingStore, setEditingNodeId]);

  // Count attached children (both in store and in current ReactFlow instance e.g. FocusDiagramModal)
  const storeChildrenCount = useProjectStore(
    useCallback(
      (s) => Object.values(s.nodes).filter((n) => n.parentId === id).length,
      [id]
    )
  );
  const rfNodes = useNodes();
  const rfChildrenCount = rfNodes.filter((n) => n.parentId === id).length;
  const childrenCount = storeChildrenCount > 0 ? storeChildrenCount : rfChildrenCount;

  const handleToggleCollapse = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      useProjectStore.getState().toggleFrameCollapse(id);
    },
    [id]
  );

  const W = storeWidth || width || 360;
  const H = storeHeight || height || 260;

  const handleResizeMouseDown = useNodeResize({
    id,
    defaultWidth: W,
    defaultHeight: H,
    minWidth: MIN_FRAME_WIDTH,
    minHeight: MIN_FRAME_HEIGHT,
    maxWidth: MAX_FRAME_WIDTH,
    maxHeight: MAX_FRAME_HEIGHT,
    disabled: isCollapsed,
    onResizeStep: ({ dx, dy }) => {
      useProjectStore.setState((s) => {
        for (const child of Object.values(s.nodes)) {
          if (child.parentId === id) {
            child.position = {
              x: child.position.x - dx,
              y: child.position.y - dy,
            };
          }
        }
      });
    },
    onResizeEnd: () => {
      useProjectStore.getState().captureNodesInFrame(id);
    },
  });

  const handleQuickAdd = useCallback(
    (direction: PlacementDirection) => {
      quickAddDirectionalNode(id, direction);
    },
    [id]
  );

  const handleTitleEditStart = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const store = useProjectStore.getState();
      if (!store.selectedNodeIds.includes(id)) {
        store.setSelectedNodes([id]);
        store.setSelectedEdges([]);
      }
      setIsEditingLocal(true);
      setEditingNodeId(id, null);
    },
    [id, setEditingNodeId]
  );

  const frameBg =
    data?.backgroundColor ||
    (isDark ? 'rgba(15, 23, 42, 0.55)' : '#ffffff');
  const frameBorderColor =
    data?.borderColor || (isDark ? '#475569' : '#94a3b8');
  const frameBorderWidth = data?.borderWidth ?? 1.5;
  const frameTextColor =
    data?.color || (isDark ? '#e2e8f0' : '#0f172a');
  const resolvedStyle = resolveNodeStyle(data, {
    fontSize: 12,
    textAlign: 'left',
    verticalAlign: 'middle',
  });

  if (isCollapsed) {
    return (
      <div
        style={{
          width: 180,
          height: 44,
          backgroundColor: frameBg,
          borderColor: frameBorderColor,
          borderWidth: frameBorderWidth,
          opacity: resolvedStyle.opacity,
        }}
        data-testid={`frame-node-${id}`}
        data-collapsed="true"
        className={`frame-drag-handle pointer-events-auto group relative rounded-xl px-3 flex items-center justify-between shadow-xl backdrop-blur-sm cursor-grab active:cursor-grabbing ${
          isNodeSelected ? 'ring-2 ring-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.6)]' : ''
        }`}
        onDoubleClick={handleToggleCollapse}
      >
        {/* Horizontal Floating Quick-Action Menu directly above frame when single frame is selected */}
        {isNodeSelected && selectedNodeCount <= 1 && <NodeFloatingActionBar nodeId={id} />}

        <Handle
          type="target"
          position={Position.Top}
          id="top"
          style={{ left: '50%', top: 0, right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
          className="!w-2 !h-2 !bg-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity"
        />
        <Handle
          type="source"
          position={Position.Right}
          id="right"
          style={{ left: '100%', top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
          className="!w-2 !h-2 !bg-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity"
        />
        <Handle
          type="source"
          position={Position.Bottom}
          id="bottom"
          style={{ left: '50%', top: '100%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
          className="!w-2 !h-2 !bg-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity"
        />
        <Handle
          type="target"
          position={Position.Left}
          id="left"
          style={{ left: 0, top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
          className="!w-2 !h-2 !bg-indigo-400 opacity-0 group-hover:opacity-100 transition-opacity"
        />

        <div
          className="flex gap-2 overflow-hidden flex-1 min-w-0 h-full"
          style={{ alignItems: verticalAlignToFlex(resolvedStyle.verticalAlign) }}
        >
          <Frame className="w-4 h-4 text-indigo-400 shrink-0" />
          <span
            className="text-xs font-semibold truncate flex-1 min-w-0"
            style={{
              color: frameTextColor,
              fontSize: resolvedStyle.fontSize,
              textAlign: resolvedStyle.textAlign,
            }}
          >
            {data?.title || data?.label || 'Container Frame'}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] bg-indigo-500/20 text-indigo-400 font-mono px-1.5 py-0.5 rounded-full border border-indigo-500/30">
            {childrenCount}
          </span>
          <button
            type="button"
            onClick={handleToggleCollapse}
            title={m.canvas.unfoldFrame}
            data-testid="frame-fold-toggle"
            className="p-0.5 rounded hover:bg-indigo-500/20 cursor-pointer transition"
          >
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        width: W,
        height: H,
        backgroundColor: frameBg,
        borderColor: isNodeSelected ? '#06b6d4' : frameBorderColor,
        borderWidth: frameBorderWidth,
        opacity: resolvedStyle.opacity,
      }}
      data-testid={`frame-node-${id}`}
      data-collapsed="false"
      className={`group relative border-dashed rounded-2xl p-3 flex flex-col transition-shadow pointer-events-none ${
        isNodeSelected
          ? 'shadow-2xl shadow-cyan-500/10 ring-2 ring-cyan-400'
          : ''
      }`}
    >
      {/* 8-Direction Corner & Edge Resize Handles (aligned with ShapeNode) */}
      <ResizeHandles
        isSelected={isNodeSelected}
        testIdPrefix="frame"
        onResizeMouseDown={handleResizeMouseDown}
        disabled={isCollapsed || isConnectorEnd}
      />

      {/* Horizontal Floating Quick-Action Menu directly above frame when single frame is selected */}
      {isNodeSelected && selectedNodeCount <= 1 && <NodeFloatingActionBar nodeId={id} />}

      {/* 4-Way Inward Target Connection Handles */}
      <Handle
        type="target"
        position={Position.Top}
        id="top"
        style={{ left: '50%', top: 0, right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-6 !h-6 !bg-transparent !border-0 !opacity-0 !z-10 !pointer-events-auto"
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right"
        style={{ left: '100%', top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-6 !h-6 !bg-transparent !border-0 !opacity-0 !z-10 !pointer-events-auto"
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom"
        style={{ left: '50%', top: '100%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-6 !h-6 !bg-transparent !border-0 !opacity-0 !z-10 !pointer-events-auto"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left"
        style={{ left: 0, top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-6 !h-6 !bg-transparent !border-0 !opacity-0 !z-10 !pointer-events-auto"
      />

      {/* Unified 4-Direction (+) Connection Handles (aligned with ShapeNode) */}
      <Handle
        type="source"
        position={Position.Top}
        id="top"
        onClick={(e) => {
          e.stopPropagation();
          handleQuickAdd('top');
        }}
        title={m.canvas.addUp}
        style={{ left: '50%', top: 0, right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-5 !h-5 !bg-indigo-600 hover:!bg-indigo-500 !text-white !rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-md z-30 cursor-crosshair !border !border-white/30 !pointer-events-auto"
      >
        <Plus className="w-3.5 h-3.5 pointer-events-none" />
      </Handle>
      <Handle
        type="source"
        position={Position.Right}
        id="right"
        onClick={(e) => {
          e.stopPropagation();
          handleQuickAdd('right');
        }}
        title={m.canvas.addRight}
        style={{ left: '100%', top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-5 !h-5 !bg-indigo-600 hover:!bg-indigo-500 !text-white !rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-md z-30 cursor-crosshair !border !border-white/30 !pointer-events-auto"
      >
        <Plus className="w-3.5 h-3.5 pointer-events-none" />
      </Handle>
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom"
        onClick={(e) => {
          e.stopPropagation();
          handleQuickAdd('bottom');
        }}
        title={m.canvas.addDown}
        style={{ left: '50%', top: '100%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-5 !h-5 !bg-indigo-600 hover:!bg-indigo-500 !text-white !rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-md z-30 cursor-crosshair !border !border-white/30 !pointer-events-auto"
      >
        <Plus className="w-3.5 h-3.5 pointer-events-none" />
      </Handle>
      <Handle
        type="source"
        position={Position.Left}
        id="left"
        onClick={(e) => {
          e.stopPropagation();
          handleQuickAdd('left');
        }}
        title={m.canvas.addLeft}
        style={{ left: 0, top: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)', translate: 'none' }}
        className="!w-5 !h-5 !bg-indigo-600 hover:!bg-indigo-500 !text-white !rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-150 shadow-md z-30 cursor-crosshair !border !border-white/30 !pointer-events-auto"
      >
        <Plus className="w-3.5 h-3.5 pointer-events-none" />
      </Handle>

      {/* Frame Header Bar (Only draggable & clickable region for selecting/moving Frame) */}
      <div
        data-testid="frame-header-bar"
        className={`frame-drag-handle pointer-events-auto cursor-grab active:cursor-grabbing min-h-8 flex items-center justify-between pb-2 border-b gap-2 ${
          isDark ? 'border-slate-700/80' : 'border-slate-300/80'
        }`}
      >
        <div
          className="flex gap-2 min-w-0 flex-1 self-stretch"
          style={{ alignItems: verticalAlignToFlex(resolvedStyle.verticalAlign) }}
        >
          <Frame className="w-4 h-4 text-indigo-400 shrink-0" />
          {isEditing ? (
            <input
              ref={inputRef}
              type="text"
              value={title}
              size={Math.max(12, Math.min(80, (title || '').length + 4))}
              onChange={(e) => {
                setIsEditingLocal(true);
                if (!isEditingStore) {
                  setEditingNodeId(id, e.target.value);
                }
                setTitle(e.target.value);
              }}
              onCompositionStart={() => {
                if (!isEditingStore) {
                  setEditingNodeId(id, '');
                }
              }}
              onCompositionEnd={(e) => {
                setTitle(e.currentTarget.value);
              }}
              onBlur={handleCommit}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.nativeEvent.isComposing) return;

                // Tab: Spawn child node
                if (e.key === 'Tab') {
                  e.preventDefault();
                  handleCommit();
                  spawnChildNode(id);
                  return;
                }

                // Enter key: commit
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCommit();
                  inputRef.current?.blur();
                  return;
                }

                // Escape
                if (e.key === 'Escape') {
                  e.preventDefault();
                  handleCancel();
                  return;
                }

                // Undo / Redo
                if ((e.metaKey || e.ctrlKey) && !e.altKey) {
                  const lowerKey = e.key.toLowerCase();
                  if (lowerKey === 'z') {
                    e.preventDefault();
                    if (e.shiftKey) {
                      useProjectStore.getState().redo();
                    } else {
                      useProjectStore.getState().undo();
                    }
                    return;
                  }
                  if (lowerKey === 'y') {
                    e.preventDefault();
                    useProjectStore.getState().redo();
                    return;
                  }
                }
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              style={{
                color: frameTextColor,
                fontSize: resolvedStyle.fontSize,
                textAlign: resolvedStyle.textAlign,
              }}
              className="nodrag nopan pointer-events-auto flex-1 min-w-0 text-xs font-semibold px-1.5 py-0.5 rounded outline-none border border-indigo-500 bg-transparent caret-cyan-400 selection:bg-indigo-500/30 truncate max-w-full"
            />
          ) : (
            <span
              data-testid="frame-title-text"
              onDoubleClick={handleTitleEditStart}
              style={{
                color: frameTextColor,
                fontSize: resolvedStyle.fontSize,
                textAlign: resolvedStyle.textAlign,
              }}
              className="flex-1 min-w-0 text-xs font-semibold px-1.5 py-0.5 rounded border border-transparent cursor-grab active:cursor-grabbing truncate max-w-full select-none"
            >
              {title || 'Container Frame'}
            </span>
          )}
          {data?.direction && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700 shrink-0">
              {data.direction}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleToggleCollapse}
          onMouseDown={(e) => e.stopPropagation()}
          title={m.canvas.foldFrame}
          data-testid="frame-fold-toggle"
          className="nodrag nopan p-1 hover:bg-slate-500/20 rounded text-slate-400 hover:text-slate-200 cursor-pointer transition shrink-0"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Frame Interior Drop Area */}
      <div className="flex-1 w-full pointer-events-none" />
    </div>
  );
}

export default React.memo(FrameNode);

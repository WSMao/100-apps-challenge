/**
 * Creative-Neuro Canvas Subsystem - Custom Text Note Node
 * Path: src/components/canvas/nodes/TextNode.tsx
 *
 * Implements:
 * - Auto-resizing inline textarea for whiteboard commentary and annotations
 * - Typography styling (fontSize, fontWeight, textAlign, color)
 * - Double-click edit workflow with Cmd/Ctrl+Enter commit and Escape cancel
 * - Subtle 4-way connection handles
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import type { NodeProps } from '@xyflow/react';
import type { NeuroNode } from '../../../types/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import { NodeFloatingActionBar } from '../NodeFloatingActionBar.tsx';
import { ResizeHandles, useNodeResize } from './ResizeHandles.tsx';
import { ConnectorHandles, useIsConnectorEndpointNode } from './ConnectorHandles.tsx';
import { quickAddDirectionalNode } from './ShapeNode.tsx';
import { resolveNodeStyle, verticalAlignToFlex } from './nodeStyleUtils.ts';
import {
  spawnChildNode,
  navigateSelectionDirectionally,
  nudgeSelectedNodes,
} from '../../workspace/ShortcutsHandler.tsx';
import { handleClipboardKey } from '../../workspace/nodeClipboardController.ts';
import { messages } from '../../../i18n/index.ts';

export function TextNode({ id, data: rawData, selected, width, height }: NodeProps) {
  const data = rawData as unknown as NeuroNode['data'];
  const isEditingStore = useProjectStore((s) => s.editingNodeId === id);
  const editingInitialValue = useProjectStore((s) => s.editingInitialValue);
  const setEditingNodeId = useProjectStore((s) => s.setEditingNodeId);

  const [isEditingLocal, setIsEditingLocal] = useState(false);
  const isEditing = isEditingLocal || isEditingStore;
  const [text, setText] = useState(data?.label || 'Double-click to edit');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';
  const isStoreSelected = useProjectStore((s) => s.selectedNodeIds.includes(id));
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const isNodeSelected = Boolean(selected || isStoreSelected);
  const isConnectorEnd = useIsConnectorEndpointNode(id);
  const isSingleSelected = isNodeSelected && selectedNodeCount === 1;
  const shouldRenderInput = isSingleSelected || isEditing;

  const storeWidth = useProjectStore((s) => s.nodes[id]?.width);
  const storeHeight = useProjectStore((s) => s.nodes[id]?.height);
  const W = storeWidth || width || 160;
  const H = storeHeight || height || 40;
  const handleResizeMouseDown = useNodeResize({
    id,
    defaultWidth: W,
    defaultHeight: H,
    minWidth: 100,
    minHeight: 32,
  });

  useEffect(() => {
    if (!isEditing) {
      setText(data?.label || '');
    }
  }, [data?.label, isEditing]);

  useEffect(() => {
    if (isEditingStore) {
      setIsEditingLocal(true);
      const currentText = data?.label || '';
      const raw = currentText.trim().toLowerCase();
      const isPlaceholder =
        !raw ||
        raw === 'double-click to edit' ||
        raw === 'type text note...' ||
        raw === 'type text here...' ||
        raw === 'text';

      if (editingInitialValue !== null && editingInitialValue !== undefined) {
        if (editingInitialValue === ' ') {
          // Space: Append from the last character!
          setText(isPlaceholder ? ' ' : currentText + ' ');
        } else if (editingInitialValue === '') {
          // IME composition start or clear: replace with empty string
          setText('');
        } else {
          // Direct type-to-edit: REPLACE content with typed character!
          setText(editingInitialValue);
        }
      } else if (!isEditingLocal) {
        // Explicit edit mode (F2 / Shift+Enter / double click): keep existing text
        setText(currentText);
      }
    }
  }, [isEditingStore, editingInitialValue, data?.label, isEditingLocal]);

  useEffect(() => {
    if (shouldRenderInput && textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
      if (isEditing) {
        if (document.activeElement !== textareaRef.current) {
          textareaRef.current.focus({ preventScroll: true });
        }
        if (editingInitialValue !== null && editingInitialValue !== undefined) {
          const len = textareaRef.current.value.length;
          textareaRef.current.setSelectionRange(len, len);
        } else if (!isEditingLocal) {
          textareaRef.current.select();
        }
      } else if (isSingleSelected) {
        if (document.activeElement !== textareaRef.current) {
          textareaRef.current.focus({ preventScroll: true });
          textareaRef.current.select();
        }
      }
    }
  }, [shouldRenderInput, isEditing, isSingleSelected, editingInitialValue, text, isEditingLocal]);

  const handleCommit = useCallback(() => {
    setIsEditingLocal(false);
    if (isEditingStore) {
      setEditingNodeId(null);
    }
    if (text !== data?.label) {
      updateNodeData(id, { label: text });
    }
  }, [id, text, data?.label, isEditingStore, setEditingNodeId, updateNodeData]);

  const resolvedStyle = resolveNodeStyle(data, {
    fontSize: 14,
    textAlign: 'center',
    verticalAlign: 'middle',
  });

  return (
    <div
      style={{
        minWidth: 100,
        minHeight: H ? Math.max(32, H) : 32,
        height: storeHeight || height ? Math.max(32, H) : undefined,
        width: W ? Math.max(100, W) : undefined,
        backgroundColor: data?.backgroundColor || 'transparent',
        borderColor: data?.borderColor || 'transparent',
        borderWidth: data?.borderWidth || 0,
        opacity: resolvedStyle.opacity,
        justifyContent: verticalAlignToFlex(resolvedStyle.verticalAlign),
      }}
      className={`relative group flex flex-col px-3 py-2 rounded-lg transition-all ${
        isNodeSelected
          ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-900 shadow-[0_0_15px_rgba(6,182,212,0.6)]'
          : ''
      }`}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const store = useProjectStore.getState();
        const storeNode = store.nodes[id];
        const gid = storeNode?.groupId || storeNode?.data?.groupId;
        if (gid && store.editingGroupId !== gid) {
          store.setEditingGroupId(gid);
          store.setSelectedNodes([id]);
          return;
        }
        setIsEditingLocal(true);
        setEditingNodeId(id, null);
      }}
    >
      {/* Horizontal Floating Quick-Action Menu directly above node when single node is selected */}
      {isNodeSelected && selectedNodeCount <= 1 && <NodeFloatingActionBar nodeId={id} />}

      {/* 8-Direction Corner & Edge Resize Handles */}
      <ResizeHandles
        isSelected={isNodeSelected}
        testIdPrefix="text"
        onResizeMouseDown={handleResizeMouseDown}
        disabled={isConnectorEnd}
      />

      {shouldRenderInput ? (
        <div
          data-testid="text-node-input-container"
          onClick={() => {
            if (isEditing) {
              textareaRef.current?.focus({ preventScroll: true });
            }
          }}
          style={{ justifyContent: verticalAlignToFlex(resolvedStyle.verticalAlign) }}
          className={`flex-1 w-full flex flex-col rounded transition-all ${
            isEditing ? 'border border-indigo-500/70' : ''
          }`}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
          onChange={(e) => {
            setIsEditingLocal(true);
            if (!isEditingStore) {
              setEditingNodeId(id, e.target.value);
            }
            setText(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
          onCompositionStart={() => {
            setIsEditingLocal(true);
            if (!isEditingStore) {
              setEditingNodeId(id, '');
            }
          }}
          onCompositionEnd={(e) => {
            setText(e.currentTarget.value);
          }}
          onBlur={handleCommit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing) return;

            // Node copy / paste (#99): this focused input stops propagation, so route ⌘C/X/V/D here (never while typing)
            if (!isEditing && handleClipboardKey(useProjectStore.getState(), e)) return;

            // Space key when single selected: append space
            if (e.key === ' ' && !isEditing) {
              e.preventDefault();
              setIsEditingLocal(true);
              setEditingNodeId(id, ' ');
              const newText = (text || '') + ' ';
              setText(newText);
              requestAnimationFrame(() => {
                if (textareaRef.current) {
                  textareaRef.current.focus({ preventScroll: true });
                  // #216: keys typed before this frame are already in the field; keep the caret after them.
                  const end = textareaRef.current.value.length;
                  textareaRef.current.setSelectionRange(end, end);
                }
              });
              return;
            }

            // Printable single character when not editing: DIRECTLY REPLACE CONTENT!
            if (e.key.length === 1 && !isEditing && !e.metaKey && !e.ctrlKey && !e.altKey) {
              const isIme =
                e.key === 'Process' ||
                Boolean((e as any).isComposing) ||
                (e as any).keyCode === 229 ||
                e.nativeEvent.isComposing;
              if (!isIme) {
                e.preventDefault();
                setIsEditingLocal(true);
                setEditingNodeId(id, e.key);
                setText(e.key);
                requestAnimationFrame(() => {
                  if (textareaRef.current) {
                    textareaRef.current.focus({ preventScroll: true });
                    // #216: keys typed before this frame are already in the field; keep the caret after them.
                    const end = textareaRef.current.value.length;
                    textareaRef.current.setSelectionRange(end, end);
                  }
                });
                return;
              }
            }

            // Tab: Spawn child node
            if (e.key === 'Tab') {
              e.preventDefault();
              handleCommit();
              spawnChildNode(id);
              return;
            }

            // Enter key: on TextNode, Enter activates edit mode if !isEditing; Cmd/Ctrl+Enter commits if isEditing
            if (e.key === 'Enter') {
              if (!isEditing) {
                e.preventDefault();
                setIsEditingLocal(true);
                setEditingNodeId(id, null);
                return;
              }
              if (e.metaKey || e.ctrlKey) {
                e.preventDefault();
                handleCommit();
                return;
              }
            }

            // Escape
            if (e.key === 'Escape') {
              e.preventDefault();
              if (isEditing) {
                setText(data?.label || '');
                setIsEditingLocal(false);
                setEditingNodeId(null);
              } else {
                const store = useProjectStore.getState();
                if (store.editingGroupId) {
                  store.setEditingGroupId(null);
                } else {
                  store.setSelectedNodes([]);
                }
              }
              return;
            }

            // Delete / Backspace when not editing
            if ((e.key === 'Delete' || e.key === 'Backspace') && !isEditing) {
              e.preventDefault();
              useProjectStore.getState().batchDelete([id], []);
              return;
            }

            // Arrows navigation when not editing
            if (!isEditing && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
              if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                navigateSelectionDirectionally(
                  e.key as 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
                );
                return;
              }
            }

            // Undo / Redo & Cmd+Arrow Nudge
            if ((e.metaKey || e.ctrlKey) && !e.altKey) {
              if (!isEditing && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                nudgeSelectedNodes(e.key, e.shiftKey);
                return;
              }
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
          style={{
            color: data?.color || (isDark ? '#f1f5f9' : '#0f172a'),
            fontSize: resolvedStyle.fontSize,
            fontWeight: data?.fontWeight || 'normal',
            textAlign: resolvedStyle.textAlign,
          }}
          className={`w-full text-sm p-0 rounded outline-none resize-none overflow-hidden leading-relaxed bg-transparent transition-all ${
            isEditing
              ? 'pointer-events-auto caret-cyan-400 selection:bg-indigo-500/30'
              : 'border-none pointer-events-none caret-transparent select-none ring-0 focus:ring-0 focus:outline-none selection:bg-transparent selection:text-inherit'
          }`}
        />
        </div>
      ) : (
        <p
          style={{
            color: data?.color || (isDark ? '#f1f5f9' : '#0f172a'),
            fontSize: resolvedStyle.fontSize,
            fontWeight: data?.fontWeight || 'normal',
            textAlign: resolvedStyle.textAlign,
          }}
          className="w-full whitespace-pre-wrap break-words leading-relaxed select-none"
        >
          {text || messages().defaults.textPlaceholder}
        </p>
      )}

      {/* Unified Dual-Layer 4-Direction (+) Connection Handles */}
      <ConnectorHandles
        onQuickAdd={(direction) => quickAddDirectionalNode(id, direction)}
      />
    </div>
  );
}

export default React.memo(TextNode);

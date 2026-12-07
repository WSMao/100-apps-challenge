import React, { useRef, useState } from 'react';
import {
  Square,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  FileCode2,
  Upload,
  Link2,
} from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import type { EdgeRoutingType, ShapeType, ToolMode } from '../../types/index.ts';
import {
  createStandaloneMindMapPayload,
  createStandaloneDiagramPayload,
} from '../../engine/index.ts';
import { spawnChildNode, spawnSiblingNode } from '../workspace/ShortcutsHandler.tsx';
import { spawnDiagramRelativeNode } from '../workspace/diagramInteractionScope.ts';
import { buildDiagramNodeBarScope } from '../diagram/diagramBarScopes.ts';
import {
  copySelection,
  cutSelection,
  duplicateSelection,
  pasteClipboard,
  resolveMenuClipboardScope,
} from '../workspace/nodeClipboardController.ts';
import { resolveDiagramByPath } from '../../engine/index.ts';
import { SHAPE_OPTIONS, CONNECTOR_OPTIONS } from '../workspace/Toolbar.tsx';
import { saveAsset } from '../../db/index.ts';
import {
  cacheAssetPreviewUrl,
  isImageFile,
  isImageUrlCandidate,
  measureImageBlobDimensions,
} from '../../utils/imageImport.ts';

interface ContextMenuProps {
  x: number;
  y: number;
  flowX: number;
  flowY: number;
  targetNodeId: string | null;
  onClose: () => void;
  onReopen?: (clientX: number, clientY: number, targetNodeId: string | null) => void;
  toolModeOverride?: ToolMode;
  /**
   * Diagram inner-node scope: the same menu edits the Diagram document at this path instead of the
   * Page (Editing and Focus). The caller hosts it in a portal above every layer.
   */
  diagramPath?: string[];
}

const EMPTY_IDS: string[] = [];

export function applyContextShapeSelection(shape: ShapeType, onClose: () => void): void {
  const store = useProjectStore.getState();
  useProjectStore.setState({
    lastCreatedNodeType: 'shape',
    lastCreatedShapeType: shape,
  });
  store.setToolMode('shape');
  onClose();
}

export function applyContextConnectorSelection(
  routingType: EdgeRoutingType,
  onClose: () => void
): void {
  const store = useProjectStore.getState();
  store.setDefaultEdgeRoutingType(routingType);
  store.setToolMode('connect');
  onClose();
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  x,
  y,
  flowX,
  flowY,
  targetNodeId,
  onClose,
  onReopen,
  toolModeOverride,
  diagramPath,
}) => {
  const addNode = useProjectStore((s) => s.addNode);
  const deleteNodes = useProjectStore((s) => s.deleteNodes);
  const deleteFrameWithContent = useProjectStore((s) => s.deleteFrameWithContent);
  const bringToFront = useProjectStore((s) => s.bringToFront);
  const sendToBack = useProjectStore((s) => s.sendToBack);
  const groupSelectedNodes = useProjectStore((s) => s.groupSelectedNodes);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const projectId = useProjectStore((s) => s.project.id);
  const selectedNodeIds = useProjectStore((s) => s.selectedNodeIds);
  const themeMode = useProjectStore((s) => s.themeMode);
  const storeToolMode = useProjectStore((s) => s.toolMode);
  const activeShapeType = useProjectStore((s) => s.lastCreatedShapeType || 'rounded');
  const activeConnectorType = useProjectStore((s) => s.defaultEdgeRoutingType || 'smoothstep');
  const diagramDoc = useProjectStore((s) =>
    diagramPath ? resolveDiagramByPath(s.nodes, diagramPath)?.doc : undefined
  );
  const diagramSelectedIds = useProjectStore((s) => {
    const sel = s.activeDiagramSelection;
    return diagramPath && sel && sel.diagramPath.join('::') === diagramPath.join('::')
      ? sel.nodeIds
      : EMPTY_IDS;
  });
  const targetNode = useProjectStore((s) => {
    if (!targetNodeId) return null;
    if (diagramPath) {
      return (
        resolveDiagramByPath(s.nodes, diagramPath)?.doc.nodes.find((n) => n.id === targetNodeId) ??
        null
      );
    }
    return s.nodes[targetNodeId];
  });
  const selectionCount = diagramPath ? diagramSelectedIds.length : selectedNodeIds.length;
  const barScope = () => buildDiagramNodeBarScope(diagramPath!, diagramDoc!, diagramSelectedIds, 1);

  /** Node copy / paste (#99): the menu addresses its own scope (Page or this Diagram), never a stale selection elsewhere. */
  const runClipboardAction = (action: 'copy' | 'cut' | 'duplicate' | 'paste') => {
    const store = useProjectStore.getState();
    if (targetNode && action !== 'paste') {
      if (diagramPath) {
        if (!diagramSelectedIds.includes(targetNode.id)) {
          store.setActiveDiagramSelection({
            diagramPath,
            nodeIds: [targetNode.id],
            edgeIds: [],
            editingItemId: null,
            editingInitialValue: null,
          });
        }
      } else if (!selectedNodeIds.includes(targetNode.id)) {
        store.setSelectedNodes([targetNode.id]);
      }
    }
    const scope = resolveMenuClipboardScope({ diagramPath });
    if (action === 'copy') void copySelection(scope);
    else if (action === 'cut') void cutSelection(scope);
    else if (action === 'duplicate') duplicateSelection(scope);
    else void pasteClipboard({ pointer: { x, y }, scope });
    onClose();
  };
  const menuItemClass = `w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
    themeMode === 'dark' ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
  }`;

  /** Page / Diagram-scoped node data patch. */
  const patchTargetData = (id: string, patch: Record<string, unknown>) => {
    if (diagramPath) {
      useProjectStore.getState().updateDiagramInnerNode(diagramPath, id, { data: patch });
    } else {
      updateNodeData(id, patch);
    }
  };
  const resizeTarget = (id: string, width: number, height: number) => {
    if (diagramPath) {
      useProjectStore.getState().updateDiagramInnerNode(diagramPath, id, { width, height });
    } else {
      useProjectStore.setState((s) => {
        const n = s.nodes[id];
        if (n) {
          n.width = width;
          n.height = height;
        }
      });
    }
  };
  const deleteTargetWithContent = (frameId: string) => {
    if (!diagramPath) {
      deleteFrameWithContent(frameId);
      return;
    }
    const toDelete = new Set<string>([frameId]);
    let added = true;
    while (added) {
      added = false;
      for (const n of diagramDoc?.nodes ?? []) {
        if (n.parentId && toDelete.has(n.parentId) && !toDelete.has(n.id)) {
          toDelete.add(n.id);
          added = true;
        }
      }
    }
    useProjectStore.getState().deleteDiagramSelection(diagramPath, { nodeIds: Array.from(toDelete) });
  };
  const effectiveToolMode = toolModeOverride ?? storeToolMode;
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [urlInput, setUrlInput] = useState(targetNode?.data?.src || '');
  const [urlError, setUrlError] = useState(false);

  const isDark = themeMode === 'dark';

  const handleReplaceImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !targetNode || !isImageFile(file)) return;
    const dims = await measureImageBlobDimensions(file);
    const assetId = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await saveAsset({
      id: assetId,
      projectId,
      mimeType: file.type || 'image/png',
      blob: file,
      fileName: file.name,
      width: dims.width,
      height: dims.height,
      createdAt: Date.now(),
    });
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      cacheAssetPreviewUrl(assetId, URL.createObjectURL(file));
    }
    patchTargetData(targetNode.id, {
      assetId,
      src: undefined,
      label: file.name || 'Image',
      fileName: file.name,
      naturalWidth: dims.width,
      naturalHeight: dims.height,
    });
    if (dims.width > 0 && dims.height > 0) {
      const currentW = targetNode.width ?? 240;
      const nextH = Math.max(48, Math.round(currentW * (dims.height / dims.width)));
      resizeTarget(targetNode.id, currentW, nextH);
    }
    onClose();
  };

  const handleApplyReplaceUrl = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!targetNode) return;
    if (!isImageUrlCandidate(urlInput)) {
      setUrlError(true);
      return;
    }
    const trimmed = urlInput.trim();
    const labelFromUrl = trimmed.startsWith('data:')
      ? 'Image'
      : trimmed.split('/').pop()?.split('?')[0] || 'Image';
    patchTargetData(targetNode.id, {
      src: trimmed,
      assetId: undefined,
      label: labelFromUrl,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden"
      data-testid={diagramPath ? 'diagram-node-context-menu' : 'canvas-context-menu'}
      style={diagramPath ? { zIndex: 2147483000 } : undefined}
      onClick={onClose}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onReopen) {
          const elements =
            typeof document.elementsFromPoint === 'function'
              ? document.elementsFromPoint(e.clientX, e.clientY)
              : [];
          let hitNodeId: string | null = null;
          for (const el of elements) {
            const nodeEl =
              el instanceof HTMLElement
                ? el.closest(diagramPath ? '[data-diagram-inner-id]' : '.react-flow__node')
                : null;
            if (nodeEl) {
              hitNodeId = nodeEl.getAttribute(diagramPath ? 'data-diagram-inner-id' : 'data-id');
              break;
            }
          }
          onReopen(e.clientX, e.clientY, hitNodeId);
        } else {
          onClose();
        }
      }}
    >
      <div
        className={`absolute rounded-xl shadow-2xl border py-1.5 min-w-48 max-h-[80vh] overflow-y-auto text-xs select-none transition-all ${
          isDark
            ? 'bg-slate-900 border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-800 shadow-slate-300/40'
        }`}
        style={{ left: Math.min(x, viewportW - 210), top: Math.min(y, viewportH - 460) }}
        onClick={(e) => e.stopPropagation()}
      >
        {targetNode ? (
          <>
            <div className="px-3 py-1 font-semibold text-[10px] text-slate-400 uppercase tracking-wider">
              Node: {targetNode.data?.label || targetNode.id}
            </div>

            {targetNode.type === 'mindmap' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    useProjectStore
                      .getState()
                      .setFocusedMindMapId(
                        targetNode.id,
                        diagramPath ? [...diagramPath, targetNode.id] : [targetNode.id]
                      );
                    onClose();
                  }}
                  data-testid="context-mindmap-focus"
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                    isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                  }`}
                >
                  <span>Focus Editing</span>
                  <kbd className="ml-auto text-[10px] opacity-60">Enter×2</kbd>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const currentMode = targetNode.data?.mindmap?.mode || 'editing';
                    useProjectStore
                      .getState()
                      .setMindMapMode(
                        diagramPath ? [...diagramPath, targetNode.id] : [targetNode.id],
                        currentMode === 'reading' ? 'editing' : 'reading'
                      );
                    onClose();
                  }}
                  data-testid="context-mindmap-mode"
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                    isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                  }`}
                >
                  <span>
                    {targetNode.data?.mindmap?.mode === 'reading'
                      ? 'Switch to Direct Editing'
                      : 'Switch to Reading Mode'}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (diagramPath) spawnDiagramRelativeNode(diagramPath, targetNode.id, 'child');
                    else spawnChildNode(targetNode.id);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                    isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Add Child Node</span>
                  <kbd className="ml-auto text-[10px] opacity-60">Tab</kbd>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (diagramPath) spawnDiagramRelativeNode(diagramPath, targetNode.id, 'sibling');
                    else spawnSiblingNode(targetNode.id);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                    isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Add Sibling Node</span>
                  <kbd className="ml-auto text-[10px] opacity-60">Enter</kbd>
                </button>
              </>
            )}

            <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />

            {(['copy', 'cut', 'duplicate', 'paste'] as const).map((action) => (
              <button
                key={action}
                type="button"
                onClick={() => runClipboardAction(action)}
                data-testid={`context-${action}`}
                className={menuItemClass}
              >
                <span>{action === 'copy' ? 'Copy' : action === 'cut' ? 'Cut' : action === 'duplicate' ? 'Duplicate' : 'Paste'}</span>
                <kbd className="ml-auto text-[10px] opacity-60">
                  {action === 'copy' ? '⌘C' : action === 'cut' ? '⌘X' : action === 'duplicate' ? '⌘D' : '⌘V'}
                </kbd>
              </button>
            ))}

            <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />

            <button
              type="button"
              onClick={() => {
                if (diagramPath) barScope().bringToFront([targetNode.id]);
                else bringToFront(targetNode.id);
                onClose();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <ArrowUp className="w-3.5 h-3.5 text-slate-400" />
              <span>Bring to Front</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (diagramPath) barScope().sendToBack([targetNode.id]);
                else sendToBack(targetNode.id);
                onClose();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <ArrowDown className="w-3.5 h-3.5 text-slate-400" />
              <span>Send to Back</span>
            </button>

            {selectionCount > 1 && (
              <button
                type="button"
                onClick={() => {
                  if (diagramPath) barScope().groupSelectedNodes();
                  else groupSelectedNodes('Group');
                  onClose();
                }}
                className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <span>Group Selected</span>
                <kbd className="ml-auto text-[10px] opacity-60">⌘G</kbd>
              </button>
            )}

            {targetNode.type === 'image' && (
              <>
                <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  data-testid="context-replace-image-file-input"
                  onChange={handleReplaceImageFile}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="context-replace-image-file"
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                    isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Replace With File</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowUrlInput((prev) => !prev);
                    setUrlError(false);
                  }}
                  data-testid="context-replace-image-url"
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                    isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Replace With URL</span>
                </button>
                {showUrlInput && (
                  <form
                    onSubmit={handleApplyReplaceUrl}
                    onClick={(e) => e.stopPropagation()}
                    className="px-3 py-1.5 flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        setUrlError(false);
                      }}
                      placeholder="https://..."
                      autoFocus
                      data-testid="context-replace-image-url-input"
                      className={`w-36 px-2 py-1 rounded border text-[11px] outline-none ${
                        urlError
                          ? 'border-rose-500'
                          : isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-100'
                          : 'bg-slate-50 border-slate-300 text-slate-800'
                      }`}
                    />
                    <button
                      type="submit"
                      data-testid="context-replace-image-url-apply"
                      className="px-2 py-1 rounded bg-cyan-500 text-slate-950 font-semibold text-[11px] cursor-pointer hover:bg-cyan-400 transition"
                    >
                      Apply
                    </button>
                  </form>
                )}
              </>
            )}

            <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />

            <button
              type="button"
              onClick={() => {
                if (diagramPath) barScope().deleteNodes([targetNode.id]);
                else deleteNodes([targetNode.id]);
                onClose();
              }}
              data-testid="context-delete-node"
              className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/10 cursor-pointer transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
              <kbd className="ml-auto text-[10px] opacity-60">Del</kbd>
            </button>

            {targetNode.type === 'frame' && (
              <button
                type="button"
                onClick={() => {
                  deleteTargetWithContent(targetNode.id);
                  onClose();
                }}
                data-testid="context-delete-frame-with-content"
                className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-rose-500 hover:bg-rose-500/10 cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete with Content</span>
              </button>
            )}
          </>
        ) : (
          <>
            {effectiveToolMode === 'shape' && (
              <div data-testid="context-shape-submenu">
                <div className="px-3 py-1 font-semibold text-[10px] text-slate-400 uppercase tracking-wider">
                  Shape Type
                </div>
                {SHAPE_OPTIONS.map(({ shape, label, icon: ShapeIcon }) => {
                  const isSelected = activeShapeType === shape;
                  return (
                    <button
                      key={shape}
                      type="button"
                      onClick={() => applyContextShapeSelection(shape, onClose)}
                      data-testid={`context-shape-option-${shape}`}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                        isSelected
                          ? 'bg-indigo-600/20 text-indigo-400 font-semibold'
                          : isDark
                          ? 'hover:bg-slate-800'
                          : 'hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <ShapeIcon className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{label}</span>
                      </span>
                      {isSelected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
                <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />
              </div>
            )}

            {effectiveToolMode === 'connect' && (
              <div data-testid="context-connector-submenu">
                <div className="px-3 py-1 font-semibold text-[10px] text-slate-400 uppercase tracking-wider">
                  Connector Type
                </div>
                {CONNECTOR_OPTIONS.map(({ type, label, icon: ConnIcon }) => {
                  const isSelected = activeConnectorType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => applyContextConnectorSelection(type, onClose)}
                      data-testid={`context-connector-option-${type}`}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                        isSelected
                          ? 'bg-indigo-600/20 text-indigo-400 font-semibold'
                          : isDark
                          ? 'hover:bg-slate-800'
                          : 'hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <ConnIcon className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{label}</span>
                      </span>
                      {isSelected && (
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
                <div className={`my-1 border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`} />
              </div>
            )}

            <div className="px-3 py-1 font-semibold text-[10px] text-slate-400 uppercase tracking-wider">
              Canvas Actions
            </div>

            <button
              type="button"
              onClick={() => runClipboardAction('paste')}
              data-testid="context-paste"
              className={menuItemClass}
            >
              <span>Paste</span>
              <kbd className="ml-auto text-[10px] opacity-60">⌘V</kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                addNode({
                  type: 'shape',
                  position: { x: flowX, y: flowY },
                  data: { label: 'New Idea', shapeType: 'rounded', locked: false },
                });
                onClose();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <Square className="w-3.5 h-3.5 text-cyan-500" />
              <span>Create Shape Node</span>
            </button>

            <button
              type="button"
              onClick={() => {
                addNode({
                  type: 'frame',
                  position: { x: flowX, y: flowY },
                  width: 360,
                  height: 260,
                  data: { title: 'Container Frame', locked: false },
                });
                onClose();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <span>Create Frame Container</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const newId = addNode(
                  createStandaloneDiagramPayload({ x: flowX, y: flowY }, isDark)
                );
                useProjectStore.getState().setSelectedNodes([newId]);
                onClose();
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5 text-purple-400" />
              <span>Create Mermaid Diagram</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const newId = addNode(
                  createStandaloneMindMapPayload({ x: flowX, y: flowY }, isDark)
                );
                useProjectStore.getState().setSelectedNodes([newId]);
                onClose();
              }}
              data-testid="context-create-mindmap"
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
              }`}
            >
              <span>Create MindMap</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};

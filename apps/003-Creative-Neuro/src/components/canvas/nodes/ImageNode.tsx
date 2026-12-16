/**
 * Creative-Neuro Canvas Subsystem - Custom Image Node
 * Path: src/components/canvas/nodes/ImageNode.tsx
 *
 * Implements:
 * - IndexedDB Asset resolution (`assetId`) & external URL (`src`) rendering
 * - Inline file-picker / URL input when spawned as an empty Image placeholder
 * - 8-direction corner and edge resizing via ResizeHandles
 * - 4-way Connector handles (top, right, bottom, left)
 * - NodeFloatingActionBar when single-selected
 */
import { imageNodeBackground } from './imageNodeBackground.ts';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Image as ImageIcon, Upload, Link2, Plus } from 'lucide-react';
import type { NeuroNode } from '../../../types/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import type { PlacementDirection } from '../../../engine/index.ts';
import {
  resolveImageSource,
  importImageFile,
  isImageFile,
  isImageUrlCandidate,
} from '../../../utils/imageImport.ts';
import { NodeFloatingActionBar } from '../NodeFloatingActionBar.tsx';
import { resolveNodeStyle } from './nodeStyleUtils.ts';
import { ImageCaption } from './ImageCaption.tsx';
import { useIsConnectorEndpointNode } from './ConnectorHandles.tsx';
import { ResizeHandles, useNodeResize } from './ResizeHandles.tsx';
import { quickAddDirectionalNode } from './ShapeNode.tsx';
import { useMessages } from '../../../i18n/index.ts';
import { PendingImageOverlay } from '../../aiImage/PendingImageOverlay.tsx';
import { ConvertImageOverlay } from '../../imageToGraphic/ConvertImageOverlay.tsx'; // #305
import { PAGE_SCOPE } from '../../../aiImages/pendingImage.ts';

export function ImageNode({ id, data: rawData, selected, width, height }: NodeProps) {
  const m = useMessages();
  const data = rawData as unknown as NeuroNode['data'];
  const storeWidth = useProjectStore((s) => s.nodes[id]?.width);
  const storeHeight = useProjectStore((s) => s.nodes[id]?.height);
  const projectId = useProjectStore((s) => s.project.id);
  const updateNodeData = useProjectStore((s) => s.updateNodeData);
  const themeMode = useProjectStore((s) => s.themeMode);
  const isDark = themeMode === 'dark';

  const isStoreSelected = useProjectStore((s) => s.selectedNodeIds.includes(id));
  const selectedNodeCount = useProjectStore((s) => s.selectedNodeIds.length);
  const isNodeSelected = Boolean(selected || isStoreSelected);
  const isConnectorEnd = useIsConnectorEndpointNode(id);

  const W = storeWidth || width || 240;
  const H = storeHeight || height || 180;

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(data?.src || null);
  const [loadError, setLoadError] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlPrompt, setShowUrlPrompt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);


  useEffect(() => {
    let cancelled = false;
    setLoadError(false);

    if (data?.assetId) {
      void resolveImageSource(data).then((url) => {
        if (!cancelled) setResolvedUrl(url);
      });
    } else {
      setResolvedUrl(data?.src || null); // no asset: synchronous, avoids an empty first paint
    }

    return () => {
      cancelled = true;
    };
  }, [data?.assetId, data?.src]);

  const handleResizeMouseDown = useNodeResize({
    id,
    defaultWidth: W,
    defaultHeight: H,
    minWidth: 60,
    minHeight: 48,
  });

  const handleFileUpload = async (file: File) => {
    if (!isImageFile(file)) return;
    const imported = await importImageFile(file, projectId);
    if (imported.previewUrl) setResolvedUrl(imported.previewUrl);
    updateNodeData(id, {
      assetId: imported.assetId,
      src: undefined,
      fileName: imported.fileName,
      label: imported.label,
      naturalWidth: imported.naturalWidth,
      naturalHeight: imported.naturalHeight,
    });
  };

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isImageUrlCandidate(urlInput)) return;
    const trimmed = urlInput.trim();
    setLoadError(false);
    setResolvedUrl(trimmed);
    setShowUrlPrompt(false);
    updateNodeData(id, {
      src: trimmed,
      assetId: undefined,
    });
  };

  const handleQuickAdd = useCallback(
    (direction: PlacementDirection) => {
      quickAddDirectionalNode(id, direction);
    },
    [id]
  );

  const resolvedStyle = resolveNodeStyle(data, { fontSize: 12, textAlign: 'center' });

  return (
    <div
      style={{
        width: W,
        height: H,
        opacity: resolvedStyle.opacity,
        borderColor: isNodeSelected
          ? '#22d3ee'
          : data?.borderColor || (isDark ? '#334155' : '#cbd5e1'),
        borderWidth: data?.borderWidth ?? 1.5,
        backgroundColor: imageNodeBackground(data ?? {}, isDark),
      }}
      className={`relative group rounded-xl border transition-shadow overflow-visible flex items-center justify-center ${
        isNodeSelected
          ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-slate-900 shadow-[0_0_18px_rgba(6,182,212,0.45)]'
          : 'shadow-sm'
      }`}
      data-testid={`image-node-${id}`}
      onDoubleClick={(e) => {
        e.stopPropagation();
        const store = useProjectStore.getState();
        const storeNode = store.nodes[id];
        const gid = storeNode?.groupId || storeNode?.data?.groupId;
        if (gid && store.editingGroupId !== gid) {
          store.setEditingGroupId(gid);
          store.setSelectedNodes([id]);
        }
      }}
    >
      {isNodeSelected && selectedNodeCount <= 1 && <NodeFloatingActionBar nodeId={id} />}

      {/* 8-Direction Resize Handles */}
      <ResizeHandles
        isSelected={isNodeSelected}
        testIdPrefix="image"
        onResizeMouseDown={handleResizeMouseDown}
        disabled={isConnectorEnd}
      />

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

      {/* Unified 4-Direction (+) Connection Handles */}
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

      <div className="w-full h-full rounded-xl overflow-hidden flex items-center justify-center">
        {resolvedUrl && !loadError ? (
          <img
            src={resolvedUrl}
            alt={data?.alt || data?.fileName || data?.label || 'Canvas image'}
            draggable={false}
            onError={() => setLoadError(true)}
            style={{ objectFit: data?.objectFit || 'contain' }}
            className="w-full h-full select-none pointer-events-none"
          />
        ) : (
          <div
            className={`flex flex-col items-center justify-center gap-2 p-3 text-center w-full h-full ${
              isDark ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            <ImageIcon className="w-7 h-7 text-indigo-400 opacity-80 pointer-events-none" />
            <span
              className="w-full font-medium select-none pointer-events-none"
              style={{
                color: data?.color ?? data?.style?.color,
                fontSize: resolvedStyle.fontSize,
                textAlign: resolvedStyle.textAlign,
              }}
            >
              {loadError ? m.canvas.imageLoadFailed : m.canvas.noImage}
            </span>
            <div className="nodrag nopan flex items-center gap-1.5">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="px-2 py-1 rounded-md text-[11px] font-medium bg-indigo-600 text-white hover:bg-indigo-500 flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                {m.canvas.upload}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowUrlPrompt((v) => !v);
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-medium border flex items-center gap-1 cursor-pointer ${
                  isDark
                    ? 'border-slate-700 hover:bg-slate-800'
                    : 'border-slate-300 hover:bg-slate-100'
                }`}
              >
                <Link2 className="w-3 h-3" />
                URL
              </button>
            </div>
            {showUrlPrompt && (
              <form onSubmit={handleApplyUrl} className="nodrag nopan flex items-center gap-1 w-full max-w-[200px]">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="https://..."
                  className={`flex-1 min-w-0 px-2 py-1 rounded text-[11px] border outline-none ${
                    isDark
                      ? 'bg-slate-900 border-slate-700 text-slate-100'
                      : 'bg-white border-slate-300 text-slate-900'
                  }`}
                />
                <button
                  type="submit"
                  className="px-2 py-1 rounded text-[11px] bg-cyan-500 text-slate-950 font-semibold cursor-pointer"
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
          </div>
        )}
      </div>

      {/* #288: AI job progress, and the pending new image offset over the original */}
      <PendingImageOverlay
        scope={PAGE_SCOPE}
        nodeId={id}
        pendingImage={data?.pendingImage}
        width={W}
        height={H}
        isDark={isDark}
      />

      {/* #305: background conversion to a Diagram (converting / converted / failed) */}
      <ConvertImageOverlay nodeId={id} isDark={isDark} />

      {/* Width-matched Image Caption (top or bottom), shared with Images inside a Diagram */}
      <ImageCaption
        id={id}
        width={W}
        data={data}
        isDark={isDark}
        isNodeSelected={isNodeSelected}
        onCommit={(caption) => updateNodeData(id, { caption })}
      />
    </div>
  );
}

export default ImageNode;

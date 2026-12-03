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
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Image as ImageIcon, Upload, Link2, Plus } from 'lucide-react';
import type { NeuroNode } from '../../../types/index.ts';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import type { PlacementDirection } from '../../../engine/index.ts';
import { saveAsset } from '../../../db/index.ts';
import {
  resolveAssetPreviewUrl,
  cacheAssetPreviewUrl,
  measureImageBlobDimensions,
  isImageFile,
  isImageUrlCandidate,
} from '../../../utils/imageImport.ts';
import { NodeFloatingActionBar } from '../NodeFloatingActionBar.tsx';
import { resolveImageCaptionConfig, resolveNodeStyle } from './nodeStyleUtils.ts';
import { ResizeHandles, useNodeResize } from './ResizeHandles.tsx';
import { quickAddDirectionalNode } from './ShapeNode.tsx';

export function ImageNode({ id, data: rawData, selected, width, height }: NodeProps) {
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

  const W = storeWidth || width || 240;
  const H = storeHeight || height || 180;

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(data?.src || null);
  const [loadError, setLoadError] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlPrompt, setShowUrlPrompt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const captionConfig = resolveImageCaptionConfig(data);
  const [isEditingCaption, setIsEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(captionConfig.caption);
  const captionCancelledRef = useRef(false);
  const captionInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditingCaption) {
      setCaptionDraft(captionConfig.caption);
    }
  }, [captionConfig.caption, isEditingCaption]);

  useEffect(() => {
    if (isEditingCaption) {
      captionInputRef.current?.focus();
      captionInputRef.current?.select();
    }
  }, [isEditingCaption]);

  const startCaptionEdit = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      captionCancelledRef.current = false;
      setCaptionDraft(captionConfig.caption);
      setIsEditingCaption(true);
    },
    [captionConfig.caption]
  );

  const commitCaptionEdit = useCallback(() => {
    if (captionCancelledRef.current) {
      captionCancelledRef.current = false;
      setIsEditingCaption(false);
      return;
    }
    const nextCaption = captionDraft.trim();
    setIsEditingCaption(false);
    if (nextCaption !== captionConfig.caption) {
      updateNodeData(id, { caption: nextCaption });
    }
  }, [captionDraft, captionConfig.caption, id, updateNodeData]);

  const cancelCaptionEdit = useCallback(() => {
    captionCancelledRef.current = true;
    setCaptionDraft(captionConfig.caption);
    setIsEditingCaption(false);
  }, [captionConfig.caption]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);

    if (data?.assetId) {
      void resolveAssetPreviewUrl(data.assetId).then((url) => {
        if (!cancelled) {
          setResolvedUrl(url || data?.src || null);
        }
      });
    } else {
      setResolvedUrl(data?.src || null);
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
    const assetId = `asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const dims = await measureImageBlobDimensions(file);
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
      const objUrl = URL.createObjectURL(file);
      cacheAssetPreviewUrl(assetId, objUrl);
      setResolvedUrl(objUrl);
    }
    updateNodeData(id, {
      assetId,
      src: undefined,
      fileName: file.name,
      label: file.name,
      naturalWidth: dims.width,
      naturalHeight: dims.height,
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
        backgroundColor:
          data?.backgroundColor && data.backgroundColor !== 'transparent'
            ? data.backgroundColor
            : isDark
            ? 'rgba(15, 23, 42, 0.8)'
            : 'rgba(255, 255, 255, 0.9)',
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
        title="Click to add up, or drag to connect"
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
        title="Click to add right, or drag to connect"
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
        title="Click to add down, or drag to connect"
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
        title="Click to add left, or drag to connect"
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
              {loadError ? 'Failed to load image' : 'No image selected'}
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
                Upload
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
                  OK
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

      {/* Width-matched Image Caption (top or bottom) */}
      <div
        data-testid={`image-caption-${id}`}
        data-caption-position={captionConfig.captionPosition}
        data-caption-overflow={captionConfig.captionOverflow}
        onDoubleClick={startCaptionEdit}
        onClick={(e) => {
          if (isEditingCaption) e.stopPropagation();
        }}
        style={{
          width: W,
          textAlign: captionConfig.textAlign,
          fontSize: captionConfig.fontSize,
          color: captionConfig.color || (isDark ? '#e2e8f0' : '#334155'),
        }}
        className={`absolute left-0 px-1 py-0.5 rounded transition-opacity select-none cursor-text z-20 ${
          captionConfig.captionPosition === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
        } ${
          captionConfig.captionOverflow === 'truncate'
            ? 'overflow-hidden text-ellipsis whitespace-nowrap'
            : captionConfig.captionOverflow === 'visible'
            ? 'overflow-visible whitespace-nowrap'
            : 'whitespace-pre-wrap break-words'
        } ${
          isEditingCaption || captionConfig.caption
            ? 'opacity-100'
            : isNodeSelected
            ? 'opacity-70'
            : 'opacity-0 group-hover:opacity-70'
        }`}
      >
        {isEditingCaption ? (
          <input
            ref={captionInputRef}
            type="text"
            data-testid={`image-caption-input-${id}`}
            className={`nodrag nopan w-full px-1.5 py-0.5 rounded border outline-none ${
              isDark
                ? 'bg-slate-900 border-cyan-500 text-slate-100'
                : 'bg-white border-cyan-500 text-slate-900'
            }`}
            style={{
              textAlign: captionConfig.textAlign,
              fontSize: captionConfig.fontSize,
              color: captionConfig.color || (isDark ? '#f8fafc' : '#0f172a'),
            }}
            value={captionDraft}
            placeholder="Add a caption..."
            onChange={(e) => setCaptionDraft(e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onBlur={commitCaptionEdit}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitCaptionEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancelCaptionEdit();
              }
            }}
          />
        ) : captionConfig.caption ? (
          <span>{captionConfig.caption}</span>
        ) : (
          <span className="italic opacity-60 text-[11px]">Double-click to add caption</span>
        )}
      </div>
    </div>
  );
}

export default ImageNode;

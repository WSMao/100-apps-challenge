/**
 * Creative-Neuro Diagram inner object views (shared look with Page)
 * Path: src/components/diagram/diagramInnerViews.tsx
 *
 * Presentational, React-Flow-free renderers for the objects living inside a Diagram
 * (Editing and Focus). Geometry, colors and typography are the same helpers the Page uses
 * (`buildShapeGeometry`, `resolveNodeStyle`, ...), so an inner Shape / Text / Line / Frame /
 * Image looks like the same object on the Page.
 */

import React from 'react';
import { ChevronDown, ChevronRight, Frame as FrameIcon, Plus } from 'lucide-react';
import type { NeuroNode } from '../../types/index.ts';
import type { ConnectPreview, PlacementDirection } from '../../engine/index.ts';
import type { EdgeRoutingType } from '../../types/index.ts';
import { buildShapeGeometry, normalizeShapeType } from '../canvas/nodes/ShapeNode.tsx';
import {
  resolveNodeStyle,
  verticalAlignToFlex,
} from '../canvas/nodes/nodeStyleUtils.ts';
import { messages, useMessages } from '../../i18n/index.ts';

export interface InnerLabelEditorProps {
  isEditing: boolean;
  draft: string;
  onDraftChange: (v: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

interface InnerBodyBaseProps extends InnerLabelEditorProps {
  node: NeuroNode;
  width: number;
  height: number;
  isDark: boolean;
}

const stopAll = (e: React.SyntheticEvent) => e.stopPropagation();

const LabelInput: React.FC<
  InnerLabelEditorProps & { color: string; fontSize: number; textAlign: 'left' | 'center' | 'right' }
> = ({ draft, onDraftChange, onCommit, onCancel, inputRef, color, fontSize, textAlign }) => (
  <input
    ref={inputRef}
    type="text"
    value={draft}
    data-testid="diagram-inner-label-input"
    onMouseDown={stopAll}
    onDoubleClick={stopAll}
    onChange={(e) => onDraftChange(e.target.value)}
    onBlur={onCommit}
    onKeyDown={(e) => {
      e.stopPropagation();
      if (e.nativeEvent.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        onCommit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.nativeEvent.stopImmediatePropagation?.();
        onCancel();
      } else if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'z' || k === 'y') {
          // Undo / Redo stay available while editing, like on the Page
          return;
        }
      }
    }}
    className="w-full outline-none bg-transparent text-xs px-1.5 py-0.5 rounded border border-cyan-400 pointer-events-auto caret-cyan-400 shadow-sm selection:bg-cyan-500/30"
    style={{ color, fontSize, textAlign }}
  />
);

/** Shape: the exact Page SVG geometry + label. */
export const InnerShapeBody: React.FC<InnerBodyBaseProps> = (p) => {
  const data = p.node.data;
  const resolved = resolveNodeStyle(data, {
    fontSize: 13,
    textAlign: 'center',
    verticalAlign: 'middle',
  });
  const color = data?.color || '#f8fafc';
  return (
    <div
      className="absolute inset-0 flex justify-center"
      style={{ alignItems: verticalAlignToFlex(resolved.verticalAlign), opacity: resolved.opacity }}
    >
      <svg
        width={p.width}
        height={p.height}
        className="absolute inset-0 pointer-events-none drop-shadow-sm"
      >
        {buildShapeGeometry(normalizeShapeType(data?.shapeType), p.width, p.height, data)}
      </svg>
      <div className="relative z-10 px-3 py-1.5 text-center max-w-[90%] w-full flex items-center justify-center">
        {p.isEditing ? (
          <LabelInput
            {...p}
            color={color}
            fontSize={resolved.fontSize}
            textAlign={resolved.textAlign as 'left' | 'center' | 'right'}
          />
        ) : (
          <span
            style={{
              color,
              fontSize: resolved.fontSize,
              fontWeight: data?.fontWeight || 'normal',
              textAlign: resolved.textAlign,
            }}
            className="w-full select-none whitespace-pre-line leading-snug block break-words min-h-[1em]"
          >
            {data?.label}
          </span>
        )}
      </div>
    </div>
  );
};

/** Text: transparent note, same typography as the Page TextNode. */
export const InnerTextBody: React.FC<InnerBodyBaseProps> = (p) => {
  const data = p.node.data;
  const resolved = resolveNodeStyle(data, {
    fontSize: 14,
    textAlign: 'left',
    verticalAlign: 'top',
  });
  const color = data?.color || (p.isDark ? '#f1f5f9' : '#0f172a');
  return (
    <div
      className="absolute inset-0 px-2 py-1 flex"
      style={{ alignItems: verticalAlignToFlex(resolved.verticalAlign), opacity: resolved.opacity }}
    >
      {p.isEditing ? (
        <LabelInput
          {...p}
          color={color}
          fontSize={resolved.fontSize}
          textAlign={resolved.textAlign as 'left' | 'center' | 'right'}
        />
      ) : (
        <p
          style={{
            color,
            fontSize: resolved.fontSize,
            fontWeight: data?.fontWeight || 'normal',
            textAlign: resolved.textAlign,
          }}
          className="w-full whitespace-pre-wrap break-words leading-relaxed select-none"
        >
          {data?.label || messages().defaults.textPlaceholder}
        </p>
      )}
    </div>
  );
};

export interface InnerFrameBodyProps extends InnerBodyBaseProps {
  /** Frame Fold toggle (header chevron / folded pill), as on the Page. */
  onToggleFold?: () => void;
  /** Number of objects folded inside (shown on the folded pill). */
  childrenCount?: number;
  /** Selected: the Frame draws its own cyan outline (as the Page Frame does). */
  isSelected?: boolean;
}

/** Frame: dashed rounded container with a header title and Fold toggle, as on the Page FrameNode. */
export const InnerFrameBody: React.FC<InnerFrameBodyProps> = (p) => {
  const m = useMessages();
  const data = p.node.data;
  const isCollapsed = Boolean(data?.collapsed);
  const resolved = resolveNodeStyle(data, {
    fontSize: 12,
    textAlign: 'left',
    verticalAlign: 'middle',
  });
  // Same fallbacks as the Page FrameNode: only an unset colour falls back ('transparent' is honoured)
  const bg = data?.backgroundColor || (p.isDark ? 'rgba(15, 23, 42, 0.55)' : '#ffffff');
  const border = data?.borderColor || (p.isDark ? '#475569' : '#94a3b8');
  const borderWidth = data?.borderWidth ?? 1.5;
  const textColor = data?.color || (p.isDark ? '#e2e8f0' : '#0f172a');
  const titleText = data?.title || data?.label;
  if (isCollapsed) {
    return (
      <div
        className={`absolute inset-0 rounded-xl px-3 flex items-center justify-between shadow-xl backdrop-blur-sm pointer-events-auto cursor-grab ${
          p.isSelected ? 'ring-2 ring-cyan-400 shadow-[0_0_15px_rgba(6,182,212,0.6)]' : ''
        }`}
        style={{
          backgroundColor: bg,
          borderColor: border,
          borderWidth,
          borderStyle: 'solid',
          opacity: resolved.opacity,
        }}
        data-testid={`diagram-inner-frame-${p.node.id}`}
        data-collapsed="true"
        onDoubleClick={(e) => {
          e.stopPropagation();
          p.onToggleFold?.();
        }}
      >
        <div
          className="flex gap-2 overflow-hidden flex-1 min-w-0 h-full"
          style={{ alignItems: verticalAlignToFlex(resolved.verticalAlign) }}
        >
          <FrameIcon className="w-4 h-4 text-indigo-400 shrink-0" />
          <span
            className="text-xs font-semibold truncate flex-1 min-w-0"
            style={{ color: textColor, fontSize: resolved.fontSize, textAlign: resolved.textAlign }}
          >
            {titleText}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] bg-indigo-500/20 text-indigo-400 font-mono px-1.5 py-0.5 rounded-full border border-indigo-500/30">
            {p.childrenCount ?? 0}
          </span>
          <button
            type="button"
            data-testid={`diagram-frame-fold-${p.node.id}`}
            title={m.canvas.unfoldFrame}
            onMouseDown={stopAll}
            onClick={(e) => {
              e.stopPropagation();
              p.onToggleFold?.();
            }}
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
      className={`absolute inset-0 border-dashed rounded-2xl p-3 flex flex-col pointer-events-none transition-shadow ${
        p.isSelected ? 'shadow-2xl shadow-cyan-500/10 ring-2 ring-cyan-400' : ''
      }`}
      style={{
        backgroundColor: bg,
        borderColor: p.isSelected ? '#06b6d4' : border,
        borderWidth,
        opacity: resolved.opacity,
      }}
      data-testid={`diagram-inner-frame-${p.node.id}`}
      data-collapsed="false"
    >
      <div
        className={`pointer-events-auto cursor-grab min-h-8 flex items-center justify-between pb-2 border-b gap-2 ${
          p.isDark ? 'border-slate-700/80' : 'border-slate-300/80'
        }`}
      >
        <div
          className="flex gap-2 min-w-0 flex-1 self-stretch"
          style={{ alignItems: verticalAlignToFlex(resolved.verticalAlign) }}
        >
          <FrameIcon className="w-4 h-4 text-indigo-400 shrink-0" />
          {p.isEditing ? (
            <LabelInput
              {...p}
              color={textColor}
              fontSize={resolved.fontSize}
              textAlign={resolved.textAlign as 'left' | 'center' | 'right'}
            />
          ) : (
            <span
              data-testid="diagram-frame-title-text"
              className="flex-1 min-w-0 text-xs font-semibold px-1.5 py-0.5 truncate select-none"
              style={{
                color: textColor,
                fontSize: resolved.fontSize,
                textAlign: resolved.textAlign,
              }}
            >
              {titleText}
            </span>
          )}
          {data?.direction && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 border border-slate-700 shrink-0">
              {data.direction}
            </span>
          )}
        </div>
        {p.onToggleFold && (
          <button
            type="button"
            data-testid={`diagram-frame-fold-${p.node.id}`}
            title={m.canvas.foldFrame}
            onMouseDown={stopAll}
            onClick={(e) => {
              e.stopPropagation();
              p.onToggleFold?.();
            }}
            className="nodrag nopan p-1 hover:bg-slate-500/20 rounded text-slate-400 hover:text-slate-200 cursor-pointer transition shrink-0"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

export interface InnerLineBodyProps {
  node: NeuroNode;
  width: number;
  height: number;
  isSelected: boolean;
  disabled: boolean;
  onEndpointMouseDown: (e: React.MouseEvent, endpoint: 'start' | 'end') => void;
  onRotateMouseDown: (e: React.MouseEvent) => void;
}

/** Line: 1D rotated line with arrow markers plus endpoint / rotate handles, as on the Page. */
export const InnerLineBody: React.FC<InnerLineBodyProps> = ({
  node,
  width: W,
  height: H,
  isSelected,
  disabled,
  onEndpointMouseDown,
  onRotateMouseDown,
}) => {
  const m = useMessages();
  const data = node.data;
  const cy = H / 2;
  const lineStroke = data?.borderColor ?? data?.style?.borderColor ?? '#94a3b8';
  const lineStrokeWidth = data?.borderWidth ?? data?.style?.borderWidth ?? 2;
  const borderStyle = data?.borderStyle ?? data?.style?.borderStyle;
  const dash = borderStyle === 'dashed' ? '6 4' : borderStyle === 'dotted' ? '2 3' : undefined;
  const opacity = data?.opacity ?? data?.style?.opacity ?? 1;
  const rotation = data?.rotation ?? data?.style?.rotation ?? 0;
  const arrowSize = data?.arrowSize ?? data?.style?.arrowSize ?? 10;
  const arrowStart = Boolean(data?.arrowStart ?? data?.style?.arrowStart);
  const arrowEnd = Boolean(data?.arrowEnd ?? data?.style?.arrowEnd);
  const markerId = `diagram-line-arrow-${node.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const x1 = arrowStart ? Math.max(2, arrowSize * 0.4) : 1;
  const x2 = W - (arrowEnd ? Math.max(2, arrowSize * 0.4) : 1);

  return (
    <div className="absolute inset-0 pointer-events-none" style={{ opacity }}>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ transform: `rotate(${rotation}deg)`, transformOrigin: 'center center' }}
      >
        <svg
          width={W}
          height={H}
          className="absolute inset-0 pointer-events-none drop-shadow-sm overflow-visible"
        >
          {(arrowStart || arrowEnd) && (
            <defs>
              <marker
                id={markerId}
                viewBox="0 0 12 12"
                refX="10"
                refY="6"
                markerWidth={arrowSize}
                markerHeight={arrowSize}
                markerUnits="userSpaceOnUse"
                orient="auto-start-reverse"
              >
                <path d="M 2 2 L 10 6 L 2 10 z" fill={lineStroke} />
              </marker>
            </defs>
          )}
          <line
            x1={1}
            y1={cy}
            x2={W - 1}
            y2={cy}
            stroke="transparent"
            strokeWidth={18}
            strokeLinecap="round"
            className="pointer-events-auto cursor-pointer"
          />
          <line
            x1={x1}
            y1={cy}
            x2={x2}
            y2={cy}
            stroke={lineStroke}
            strokeWidth={lineStrokeWidth}
            strokeDasharray={dash}
            strokeLinecap="round"
            markerStart={arrowStart ? `url(#${markerId})` : undefined}
            markerEnd={arrowEnd ? `url(#${markerId})` : undefined}
            className="pointer-events-none"
          />
        </svg>
        {isSelected && !disabled && (
          <>
            <div
              data-testid="diagram-line-handle-start"
              title={m.canvas.lineEnd}
              onMouseDown={(e) => onEndpointMouseDown(e, 'start')}
              className="nodrag nopan pointer-events-auto absolute -left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-cyan-400 border-2 border-slate-950 shadow cursor-ew-resize z-30 hover:scale-125 transition-transform"
            />
            <div
              data-testid="diagram-line-handle-end"
              title={m.canvas.lineEnd}
              onMouseDown={(e) => onEndpointMouseDown(e, 'end')}
              className="nodrag nopan pointer-events-auto absolute -right-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-cyan-400 border-2 border-slate-950 shadow cursor-ew-resize z-30 hover:scale-125 transition-transform"
            />
            <div className="pointer-events-none absolute left-1/2 -top-5 -translate-x-1/2 w-px h-5 bg-cyan-400/70" />
            <div
              data-testid="diagram-line-handle-rotate"
              title={m.canvas.lineRotate}
              onMouseDown={onRotateMouseDown}
              className="nodrag nopan pointer-events-auto absolute left-1/2 -top-7 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-slate-950 shadow cursor-grab active:cursor-grabbing z-30 hover:scale-125 transition-transform"
            />
          </>
        )}
      </div>
    </div>
  );
};

const PLUS_DIRECTIONS: ReadonlyArray<{
  id: PlacementDirection;
  style: React.CSSProperties;
  title: string;
}> = [
  { id: 'top', style: { left: '50%', top: 0 }, get title() { return messages().canvas.addUp; } },
  { id: 'right', style: { left: '100%', top: '50%' }, get title() { return messages().canvas.addRight; } },
  { id: 'bottom', style: { left: '50%', top: '100%' }, get title() { return messages().canvas.addDown; } },
  { id: 'left', style: { left: 0, top: '50%' }, get title() { return messages().canvas.addLeft; } },
];

export interface InnerConnectorHandlesProps {
  nodeId: string;
  /** True while a Connector ending at this node is selected: no hover `+`, nothing over its endpoint handles. */
  suppressed?: boolean;
  /** Press on a `+`: a click (no movement) quick-adds a neighbor, a drag connects to a target. */
  onConnectDragStart: (e: React.MouseEvent, direction: PlacementDirection) => void;
}

/** The 4 edge `+` ConnectorHandles of the Page, without React Flow: click to add, drag to connect. */
export const InnerConnectorHandles: React.FC<InnerConnectorHandlesProps> = ({
  nodeId,
  suppressed = false,
  onConnectDragStart,
}) => (
  <>
    {PLUS_DIRECTIONS.map(({ id, style, title }) => (
      <button
        key={id}
        type="button"
        data-testid={`diagram-inner-plus-${nodeId}-${id}`}
        title={title}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onConnectDragStart(e, id);
        }}
        onClick={(e) => {
          e.stopPropagation();
        }}
        style={{ ...style, transform: 'translate(-50%, -50%)' }}
        className={`nodrag nopan absolute w-5 h-5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center opacity-0 ${
          suppressed ? '' : 'group-hover/dgnode:opacity-100'
        } transition-opacity duration-150 shadow-md z-30 cursor-crosshair border border-white/30 ${
          suppressed ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      >
        <Plus className="w-3.5 h-3.5 pointer-events-none" />
      </button>
    ))}
  </>
);

/** Live Connector preview path (drawn inside a Diagram world-layer `<svg>`). */
export const ConnectPreviewPath: React.FC<{
  preview: ConnectPreview;
  routingType: EdgeRoutingType;
}> = ({ preview, routingType }) => (
  <path
    data-testid="diagram-connect-preview"
    data-routing={routingType}
    data-target-id={preview.targetId ?? undefined}
    d={preview.pathD}
    fill="none"
    stroke="#06b6d4"
    strokeWidth={2}
    strokeLinecap="round"
    strokeDasharray="6 4"
  />
);

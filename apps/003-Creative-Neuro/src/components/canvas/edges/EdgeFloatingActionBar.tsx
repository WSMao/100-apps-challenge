import React, { useMemo, useState } from 'react';
import { useEdges, useReactFlow } from '@xyflow/react';
import {
  Spline,
  CornerDownRight,
  Minus,
  ArrowRight,
  ArrowLeftRight,
  Trash2,
  GitCommit,
  Type,
  ArrowUp,
  ArrowDown,
  AlignCenterHorizontal,
} from 'lucide-react';
import { useProjectStore } from '../../../store/useProjectStore.ts';
import type {
  ConnectorLabelPlacement,
  EdgeRoutingType,
  NeuroEdge,
  NeuroEdgeData,
  NodeStyle,
} from '../../../types/index.ts';
import { TextStylePalette } from '../NodeFloatingActionBar.tsx';
import { clampFontSize } from '../nodes/nodeStyleUtils.ts';

export interface EdgeFloatingActionBarProps {
  edgeId?: string;
  edgeIds?: string[];
}

export const EdgeFloatingActionBar: React.FC<EdgeFloatingActionBarProps> = ({ edgeId, edgeIds }) => {
  const edges = useProjectStore((s) => s.edges);
  const updateEdgeData = useProjectStore((s) => s.updateEdgeData);
  const batchUpdateEdgeData = useProjectStore((s) => s.batchUpdateEdgeData);
  const deleteEdges = useProjectStore((s) => s.deleteEdges);
  const themeMode = useProjectStore((s) => s.themeMode);
  const rfEdges = useEdges();
  const rfInstance = useReactFlow();

  const targetIds = useMemo(() => {
    if (edgeIds && edgeIds.length > 0) return edgeIds;
    if (edgeId) return [edgeId];
    return [];
  }, [edgeId, edgeIds]);

  const isStoreEdge = useMemo(
    () => targetIds.some((id) => Boolean(edges[id])),
    [targetIds, edges]
  );

  const targetEdges = useMemo(() => {
    if (isStoreEdge) {
      return targetIds.map((id) => edges[id]).filter(Boolean);
    }
    return targetIds
      .map((id) => rfEdges.find((e) => e.id === id) as unknown as NeuroEdge | undefined)
      .filter((e): e is NeuroEdge => Boolean(e));
  }, [targetIds, edges, isStoreEdge, rfEdges]);

  const [showLabelStylePalette, setShowLabelStylePalette] = useState(false);

  if (targetEdges.length === 0) return null;

  const isDark = themeMode === 'dark';
  const isMulti = targetEdges.length > 1;
  const primaryEdge = targetEdges[0];
  const data = primaryEdge.data || {};
  const rawRouting = (data.routingType || primaryEdge.type || 'smoothstep') as string;
  const currentRouting: EdgeRoutingType =
    rawRouting === 'jump' || rawRouting === 'default'
      ? 'straight'
      : (rawRouting as EdgeRoutingType);
  const currentLineStyle = data.lineStyle || 'solid';
  const currentStrokeWidth = data.strokeWidth || 1.5;
  const currentColor = data.color || '#64748b';
  const currentArrowStart = Boolean(data.arrowStart);
  const currentArrowEnd = data.arrowEnd !== false;
  const currentLabelPlacement: ConnectorLabelPlacement = data.labelPlacement || 'on-line';
  const currentLabelStyle: NodeStyle = data.labelStyle || {};
  const labelFontSize = clampFontSize(currentLabelStyle.fontSize ?? 11, 11);
  const labelTextColor = currentLabelStyle.color || (isDark ? '#e2e8f0' : '#1e293b');
  const labelTextAlign = currentLabelStyle.textAlign || 'center';
  const labelVerticalAlign = currentLabelStyle.verticalAlign || 'middle';
  const labelBgColor = currentLabelStyle.backgroundColor || '';

  const STROKE_WIDTH_OPTIONS = [
    { value: 1.5, label: '細', title: 'Thin (1.5px)', testId: 'edge-width-thin' },
    { value: 2.5, label: '中', title: 'Medium (2.5px)', testId: 'edge-width-medium' },
    { value: 4, label: '粗', title: 'Thick (4px)', testId: 'edge-width-thick' },
  ];

  const STROKE_COLOR_OPTIONS = [
    { value: '#64748b', name: 'slate', title: 'Slate (#64748b)' },
    { value: '#6366f1', name: 'indigo', title: 'Indigo (#6366f1)' },
    { value: '#06b6d4', name: 'cyan', title: 'Cyan (#06b6d4)' },
    { value: '#10b981', name: 'emerald', title: 'Emerald (#10b981)' },
    { value: '#f59e0b', name: 'amber', title: 'Amber (#f59e0b)' },
    { value: '#f43f5e', name: 'rose', title: 'Rose (#f43f5e)' },
  ];

  const handleUpdate = (patch: Partial<NeuroEdgeData>) => {
    if (isStoreEdge) {
      if (isMulti) {
        batchUpdateEdgeData(targetIds, patch);
      } else {
        updateEdgeData(targetIds[0], patch);
      }
    } else {
      rfInstance.setEdges((eds) =>
        eds.map((ed) =>
          targetIds.includes(ed.id)
            ? {
                ...ed,
                data: {
                  ...(ed.data || {}),
                  ...patch,
                },
              }
            : ed
        )
      );
    }
  };

  const handleDelete = () => {
    if (isStoreEdge) {
      deleteEdges(targetIds);
    } else {
      rfInstance.setEdges((eds) => eds.filter((ed) => !targetIds.includes(ed.id)));
    }
  };

  return (
    <div
      className={`flex items-center gap-1 px-2 py-1 rounded-xl shadow-2xl border text-xs select-none transition-all z-[999999] pointer-events-auto ${
        isDark
          ? 'bg-slate-900 border-slate-700 text-slate-100'
          : 'bg-white border-slate-200 text-slate-800 shadow-slate-200/50'
      }`}
      style={{ zIndex: 999999 }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      data-testid="edge-floating-action-bar"
    >
      {/* Multi-Selection Counter Indicator */}
      {isMulti && (
        <>
          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-400 font-bold text-[10px]">
            <GitCommit className="w-3 h-3 text-cyan-400" />
            <span>{targetEdges.length} 連線</span>
          </div>
          <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />
        </>
      )}

      {/* 1. Routing Type Options (Straight, Smoothstep, Bezier) */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => handleUpdate({ routingType: 'smoothstep' })}
          title="Step"
          className={`px-1.5 py-1 rounded flex items-center gap-1 text-[11px] font-medium transition cursor-pointer ${
            currentRouting === 'smoothstep'
              ? 'bg-indigo-600 text-white font-semibold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-300'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-route-smoothstep"
        >
          <CornerDownRight className="w-3.5 h-3.5 text-indigo-400" />
          <span>Step</span>
        </button>

        <button
          type="button"
          onClick={() => handleUpdate({ routingType: 'bezier' })}
          title="Curve"
          className={`px-1.5 py-1 rounded flex items-center gap-1 text-[11px] font-medium transition cursor-pointer ${
            currentRouting === 'bezier'
              ? 'bg-indigo-600 text-white font-semibold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-300'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-route-bezier"
        >
          <Spline className="w-3.5 h-3.5 text-purple-400" />
          <span>Curve</span>
        </button>

        <button
          type="button"
          onClick={() => handleUpdate({ routingType: 'straight' })}
          title="Line"
          className={`px-1.5 py-1 rounded flex items-center gap-1 text-[11px] font-medium transition cursor-pointer ${
            currentRouting === 'straight'
              ? 'bg-indigo-600 text-white font-semibold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-300'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-route-straight"
        >
          <Minus className="w-3.5 h-3.5 text-amber-400" />
          <span>Line</span>
        </button>
      </div>

      <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* 1.5 Stroke Width Options */}
      <div className="flex items-center gap-0.5">
        {STROKE_WIDTH_OPTIONS.map((w) => (
          <button
            key={w.value}
            type="button"
            onClick={() => handleUpdate({ strokeWidth: w.value })}
            title={w.title}
            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
              currentStrokeWidth === w.value
                ? 'bg-indigo-500/20 text-indigo-400 font-bold'
                : isDark
                ? 'hover:bg-slate-800 text-slate-400'
                : 'hover:bg-slate-100 text-slate-600'
            }`}
            data-testid={w.testId}
          >
            {w.label}
          </button>
        ))}
      </div>

      <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* 1.75 Stroke Color Swatches */}
      <div className="flex items-center gap-1 px-0.5">
        {STROKE_COLOR_OPTIONS.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => handleUpdate({ color: c.value })}
            title={c.title}
            aria-label={c.title}
            className={`w-3.5 h-3.5 rounded-full transition cursor-pointer border ${
              currentColor === c.value
                ? 'ring-2 ring-cyan-400 ring-offset-1 ring-offset-slate-900 scale-110 border-white'
                : 'border-slate-500/40 hover:scale-110'
            }`}
            style={{ backgroundColor: c.value }}
            data-testid={`edge-color-${c.name}`}
          />
        ))}
      </div>

      <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* 2. Line Pattern Options */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => handleUpdate({ lineStyle: 'solid' })}
          title="Solid (實線)"
          className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
            currentLineStyle === 'solid'
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-style-solid"
        >
          — 實線
        </button>
        <button
          type="button"
          onClick={() => handleUpdate({ lineStyle: 'dashed' })}
          title="Dashed (虛線)"
          className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
            currentLineStyle === 'dashed'
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-style-dashed"
        >
          ┄ 虛線
        </button>
        <button
          type="button"
          onClick={() => handleUpdate({ lineStyle: 'dotted' })}
          title="Dotted (點線)"
          className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition cursor-pointer ${
            currentLineStyle === 'dotted'
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-style-dotted"
        >
          ┈ 點線
        </button>
      </div>

      <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* 3. Arrow Head Toggle */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => handleUpdate({ arrowEnd: true, arrowStart: false })}
          title="Forward Arrow (單向)"
          className={`p-1 rounded transition cursor-pointer ${
            currentArrowEnd && !currentArrowStart
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-arrow-forward"
        >
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleUpdate({ arrowEnd: true, arrowStart: true })}
          title="Bidirectional Arrow (雙向)"
          className={`p-1 rounded transition cursor-pointer ${
            currentArrowEnd && currentArrowStart
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-arrow-bidirectional"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleUpdate({ arrowEnd: false, arrowStart: false })}
          title="No Arrow (無箭頭)"
          className={`p-1 rounded text-xs transition cursor-pointer ${
            !currentArrowEnd && !currentArrowStart
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-arrow-none"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* 3.5 Connector Label Placement (Above / On-Line / Below) & Text Style */}
      <div className="relative flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => handleUpdate({ labelPlacement: 'above' })}
          title="Label Above Line"
          className={`p-1 rounded transition cursor-pointer ${
            currentLabelPlacement === 'above'
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-label-placement-above"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleUpdate({ labelPlacement: 'on-line' })}
          title="Label On-Line (Mask Stroke)"
          className={`p-1 rounded transition cursor-pointer ${
            currentLabelPlacement === 'on-line'
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-label-placement-on-line"
        >
          <AlignCenterHorizontal className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleUpdate({ labelPlacement: 'below' })}
          title="Label Below Line"
          className={`p-1 rounded transition cursor-pointer ${
            currentLabelPlacement === 'below'
              ? 'bg-indigo-500/20 text-indigo-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-label-placement-below"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setShowLabelStylePalette((v) => !v)}
          title="Label Text Style"
          className={`p-1 rounded transition cursor-pointer ${
            showLabelStylePalette
              ? 'bg-cyan-500/20 text-cyan-400 font-bold'
              : isDark
              ? 'hover:bg-slate-800 text-slate-400'
              : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="edge-label-style-btn"
        >
          <Type className="w-3.5 h-3.5" />
        </button>

        {showLabelStylePalette && (
          <div
            className={`absolute top-full right-0 mt-1 p-2.5 w-56 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
              isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
            }`}
            data-testid="edge-label-style-popover"
          >
            <TextStylePalette
              color={labelTextColor}
              fontSize={labelFontSize}
              textAlign={labelTextAlign}
              verticalAlign={labelVerticalAlign}
              isDark={isDark}
              embedded={true}
              onApplyStyle={(patch) =>
                handleUpdate({
                  labelStyle: {
                    ...currentLabelStyle,
                    ...patch,
                  },
                })
              }
              onClose={() => setShowLabelStylePalette(false)}
            />
            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-700/30 text-[10px]">
              <span className={isDark ? 'text-slate-300' : 'text-slate-600'}>Label BG</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdate({
                      labelStyle: {
                        ...currentLabelStyle,
                        backgroundColor: undefined,
                      },
                    })
                  }
                  className={`px-1.5 py-0.5 rounded border text-[10px] cursor-pointer ${
                    !labelBgColor
                      ? 'border-cyan-400 text-cyan-400'
                      : isDark
                      ? 'border-slate-700 text-slate-400'
                      : 'border-slate-300 text-slate-600'
                  }`}
                  data-testid="edge-label-bg-auto"
                >
                  Auto
                </button>
                <input
                  type="color"
                  aria-label="Label Background Color"
                  data-testid="edge-label-bg-custom"
                  value={
                    /^#[0-9a-fA-F]{6}$/.test(labelBgColor)
                      ? labelBgColor
                      : isDark
                      ? '#0f172a'
                      : '#ffffff'
                  }
                  onChange={(e) =>
                    handleUpdate({
                      labelStyle: {
                        ...currentLabelStyle,
                        backgroundColor: e.target.value,
                      },
                    })
                  }
                  className="w-7 h-5 p-0 border border-slate-400/50 rounded bg-transparent cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <div className={`w-[1px] h-3.5 mx-0.5 ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`} />

      {/* 4. Delete Edge Button */}
      <button
        type="button"
        onClick={handleDelete}
        title={isMulti ? `Delete All (${targetIds.length}) Connections` : 'Delete Connection'}
        className="p-1 rounded hover:bg-rose-500/20 text-rose-400 transition cursor-pointer"
        data-testid="edge-delete-button"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

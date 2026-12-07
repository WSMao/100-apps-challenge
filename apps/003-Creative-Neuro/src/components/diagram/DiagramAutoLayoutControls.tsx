/**
 * Creative-Neuro Diagram Subsystem - Shared Auto Layout & Pop-out Menu Controls
 * Path: src/components/diagram/DiagramAutoLayoutControls.tsx
 *
 * Shared between Page DiagramContainerBox header and FocusDiagramModal control bar.
 * Provides:
 * - Auto Layout button with 1000ms trigger flash & persistent highlight when Continuous=true
 * - Adjacent Pop-out Menu with Line Jump, Connector Routing, Spacing, Continuous, and Layout Direction
 */

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import type {
  DiagramDocument,
  DiagramFloatingLayout,
  DiagramOrientation,
  EdgeRoutingType,
  ElkSpacingPreset,
} from '../../types/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';

export const AUTO_LAYOUT_FLASH_MS = 1000;

export interface DiagramAutoLayoutControlsProps {
  diagramPath: string[];
  doc: DiagramDocument;
  isDark: boolean;
  variant?: 'page' | 'focus';
  initialMenuOpen?: boolean;
  onAfterAutoLayout?: () => void;
}

const ROUTING_OPTIONS: ReadonlyArray<{
  id: EdgeRoutingType;
  label: string;
  title: string;
}> = [
  { id: 'smoothstep', label: 'Step', title: '正交直角折線 (Smoothstep)' },
  { id: 'bezier', label: 'Curve', title: '平滑貝茲曲線 (Bezier)' },
  { id: 'straight', label: 'Line', title: '直線 (Straight)' },
];

const FLOATING_OPTIONS: ReadonlyArray<{
  id: DiagramFloatingLayout;
  label: string;
  title: string;
}> = [
  { id: 'leave', label: '不排列', title: 'Floating 物件留在原地，並視為固定障礙物' },
  { id: 'gather', label: '集中', title: '排版後把 Floating 物件整齊排成一區' },
];

const DIRECTION_OPTIONS: ReadonlyArray<{
  value: DiagramOrientation;
  label: string;
}> = [
  { value: 'TB', label: 'TB (Top to Bottom)' },
  { value: 'LR', label: 'LR (Left to Right)' },
  { value: 'BT', label: 'BT (Bottom to Top)' },
  { value: 'RL', label: 'RL (Right to Left)' },
];

export const DiagramAutoLayoutControls: React.FC<DiagramAutoLayoutControlsProps> = ({
  diagramPath,
  doc,
  isDark,
  variant = 'page',
  initialMenuOpen = false,
  onAfterAutoLayout,
}) => {
  const runDiagramAutoLayout = useProjectStore((s) => s.runDiagramAutoLayout);
  const setDiagramContinuousLayout = useProjectStore((s) => s.setDiagramContinuousLayout);
  const setDiagramFloatingLayout = useProjectStore((s) => s.setDiagramFloatingLayout);
  const setDiagramOrientation = useProjectStore((s) => s.setDiagramOrientation);
  const setDiagramLayoutSpacing = useProjectStore((s) => s.setDiagramLayoutSpacing);
  const setDiagramConnectorRouting = useProjectStore((s) => s.setDiagramConnectorRouting);
  const setDiagramLineJumpsEnabled = useProjectStore((s) => s.setDiagramLineJumpsEnabled);

  const [isFlashing, setIsFlashing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(initialMenuOpen);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  // The Diagram header is its own stacking context, so an inline popover would sit UNDER the canvas
  // and its lower options could not be clicked. Render it in a body portal, anchored (fixed) below the button.
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const canPortal = typeof document !== 'undefined';

  const renderPopover = (node: React.ReactElement) =>
    canPortal && anchor ? createPortal(node, document.body) : node;

  const diagramId = diagramPath[diagramPath.length - 1] || 'diagram';
  const isReading = doc.mode === 'reading';
  const isHighlighted = Boolean(doc.continuousLayout || isFlashing);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) {
        clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(t) &&
        !popoverRef.current?.contains(t)
      ) {
        setMenuOpen(false);
      }
    };
    // Capture phase: canvases stopPropagation on mousedown, which would otherwise hide outside clicks.
    document.addEventListener('mousedown', handleOutside, true);
    return () => document.removeEventListener('mousedown', handleOutside, true);
  }, [menuOpen]);

  const handleAutoLayoutClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isReading) return;
    runDiagramAutoLayout(diagramPath);
    setIsFlashing(true);
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = setTimeout(() => {
      setIsFlashing(false);
      flashTimerRef.current = null;
    }, AUTO_LAYOUT_FLASH_MS);
    onAfterAutoLayout?.();
  };

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    const r = containerRef.current?.getBoundingClientRect();
    if (r) setAnchor({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    setMenuOpen((prev) => !prev);
  };

  const autoTestId =
    variant === 'focus'
      ? 'focus-diagram-auto-layout'
      : `diagram-auto-layout-${diagramId}`;
  const menuBtnTestId =
    variant === 'focus'
      ? 'focus-diagram-auto-layout-menu-btn'
      : `diagram-auto-layout-menu-btn-${diagramId}`;

  return (
    <div
      ref={containerRef}
      className="nodrag nopan relative inline-flex items-center"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="inline-flex items-center rounded-md overflow-hidden border border-transparent">
        <button
          type="button"
          data-testid={autoTestId}
          data-auto-layout-active={isHighlighted ? 'true' : 'false'}
          disabled={isReading}
          onClick={handleAutoLayoutClick}
          title={
            doc.continuousLayout
              ? 'Auto Layout (Continuous Active — click to re-run ELK)'
              : 'Auto Layout (ELK hierarchical layout)'
          }
          className={`flex items-center gap-1 font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            variant === 'focus' ? 'px-2.5 py-1 text-xs rounded-l-lg' : 'px-1.5 py-0.5 text-[10px] rounded-l'
          } ${
            isHighlighted
              ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/30 hover:bg-indigo-500'
              : isDark
              ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
          }`}
        >
          <LayoutGrid className={variant === 'focus' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
          <span>{variant === 'focus' ? 'Auto Layout' : 'Auto'}</span>
        </button>

        <button
          type="button"
          data-testid={menuBtnTestId}
          aria-expanded={menuOpen}
          disabled={isReading}
          onClick={handleToggleMenu}
          title="Auto Layout Options (Line Jump, Connector, Spacing, Continuous, Direction)"
          className={`flex items-center justify-center border-l transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            variant === 'focus' ? 'px-1.5 py-1.5 rounded-r-lg' : 'px-1 py-1 rounded-r'
          } ${
            isHighlighted
              ? 'bg-indigo-600 text-white border-indigo-400/50 hover:bg-indigo-500'
              : isDark
              ? 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
          }`}
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>

      {menuOpen && renderPopover(
        <div
          ref={popoverRef}
          data-testid="diagram-auto-layout-popover"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          style={canPortal && anchor ? { position: 'fixed', top: anchor.top, right: anchor.right } : undefined}
          className={`${canPortal && anchor ? '' : 'absolute right-0 top-full mt-1.5'} w-64 p-3 rounded-xl border shadow-2xl ${
            variant === 'focus' ? 'z-[1000100]' : 'z-[10000]'
          } space-y-2.5 text-xs ${
            isDark
              ? 'bg-slate-900/95 border-slate-700 text-slate-100 shadow-black/60'
              : 'bg-white/95 border-slate-200 text-slate-800 shadow-slate-300/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Auto Layout Settings
            </span>
          </div>

          {/* Layout Direction */}
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-400">
              Layout Direction
            </label>
            <select
              value={doc.diagramOrientation || 'TB'}
              data-testid="focus-diagram-direction"
              onChange={(e) =>
                setDiagramOrientation(diagramPath, e.target.value as DiagramOrientation)
              }
              className={`w-full text-xs rounded-lg px-2 py-1.5 border outline-none cursor-pointer ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-100 focus:border-indigo-500'
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-indigo-500'
              }`}
            >
              {DIRECTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Spacing Preset */}
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-400">
              Spacing
            </label>
            <select
              value={doc.layoutSpacing || 'normal'}
              data-testid="focus-diagram-spacing"
              onChange={(e) =>
                setDiagramLayoutSpacing(diagramPath, e.target.value as ElkSpacingPreset)
              }
              className={`w-full text-xs rounded-lg px-2 py-1.5 border outline-none cursor-pointer ${
                isDark
                  ? 'bg-slate-800 border-slate-700 text-slate-100 focus:border-indigo-500'
                  : 'bg-slate-50 border-slate-200 text-slate-800 focus:border-indigo-500'
              }`}
            >
              <option value="compact">Compact (36 / 60)</option>
              <option value="normal">Normal (50 / 80)</option>
              <option value="spacious">Spacious (80 / 130)</option>
            </select>
          </div>

          {/* Connector Routing Type */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              Connector
            </span>
            <div
              data-testid="focus-diagram-edge-routing"
              className={`grid grid-cols-3 gap-1 p-0.5 rounded-lg border ${
                isDark
                  ? 'bg-slate-800/90 border-slate-700'
                  : 'bg-slate-100 border-slate-200'
              }`}
            >
              {ROUTING_OPTIONS.map((opt) => {
                const active = (doc.connectorRouting || 'smoothstep') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`focus-routing-${opt.id}`}
                    onClick={() => setDiagramConnectorRouting(diagramPath, opt.id)}
                    title={opt.title}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : isDark
                        ? 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Floating (objects with no Connector attached) */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-slate-400">
              Floating
            </span>
            <div
              data-testid="diagram-floating-layout"
              className={`grid grid-cols-2 gap-1 p-0.5 rounded-lg border ${
                isDark
                  ? 'bg-slate-800/90 border-slate-700'
                  : 'bg-slate-100 border-slate-200'
              }`}
            >
              {FLOATING_OPTIONS.map((opt) => {
                const active = (doc.floatingLayout === 'gather' ? 'gather' : 'leave') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`diagram-floating-${opt.id}`}
                    aria-pressed={active}
                    onClick={() => setDiagramFloatingLayout(diagramPath, opt.id)}
                    title={opt.title}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : isDark
                        ? 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Line Jump & Continuous Checkboxes */}
          <div className="pt-1 border-t border-slate-700/40 space-y-1.5">
            <button
              type="button"
              data-testid="focus-diagram-line-jump-toggle"
              aria-pressed={Boolean(doc.lineJumpsEnabled)}
              onClick={() =>
                setDiagramLineJumpsEnabled(diagramPath, !doc.lineJumpsEnabled)
              }
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                doc.lineJumpsEnabled
                  ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/40'
                  : isDark
                  ? 'bg-slate-800/70 text-slate-300 border-slate-700 hover:bg-slate-800'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span>Line Jump</span>
              <span>{doc.lineJumpsEnabled ? 'ON' : 'OFF'}</span>
            </button>

            <label
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer select-none transition ${
                isDark
                  ? 'bg-slate-800/70 border-slate-700 text-slate-200 hover:border-indigo-500/50'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-indigo-400'
              }`}
            >
              <span>Continuous</span>
              <input
                type="checkbox"
                data-testid="focus-diagram-continuous-checkbox"
                checked={Boolean(doc.continuousLayout)}
                onChange={(e) =>
                  setDiagramContinuousLayout(diagramPath, e.target.checked)
                }
                className="accent-indigo-500 cursor-pointer"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};

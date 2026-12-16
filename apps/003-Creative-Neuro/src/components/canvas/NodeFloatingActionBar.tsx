import React, { useMemo, useState } from 'react';
import {
  Bold,
  Square,
  Circle,
  Diamond,
  Database,
  Hexagon,
  RectangleHorizontal,
  Pill,
  Columns3,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
  Trash2,
  Ungroup,
  Group,
  Lock,
  Unlock,
  Shapes,
  Palette,
  Type,
  PenTool,
  BoxSelect,
  AlignLeft,
  AlignCenter,
  AlignCenterHorizontal,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  Minus,
  RotateCw,
  ArrowRight,
  ArrowLeftRight,
  GripVertical,
  Workflow,
} from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { useDraggableFloatingBar } from './hooks/useDraggableFloatingBar.ts';
import type {
  DiagramOrientation,
  ImageCaptionOverflow,
  ImageCaptionPosition,
  NeuroNode,
  NeuroNodeData,
  ShapeType,
  NodeStyle,
  VerticalAlign,
} from '../../types/index.ts';
import type { AlignmentActionType } from '../../engine/index.ts';
import {
  clampFontSize,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  resolveImageCaptionConfig,
} from './nodes/nodeStyleUtils.ts';
import { computeFabClearance, resolveFabPlacement } from './fabClearance.ts';
import { colorName, messages, useMessages } from '../../i18n/index.ts';
import { RefreshCw, Wand2 } from 'lucide-react';
import { canEditImage, canRegenerateImage, PAGE_SCOPE, type ImageScope } from '../../aiImages/index.ts';
import { openEditImageDialog } from '../aiImage/editImageDialogState.ts';
import { requestRegenerateImage } from '../aiImage/regenerateImageAction.ts';

/**
 * Container-agnostic bindings for the Floating Action Bar. The Page uses the global store;
 * a Diagram (Editing / Focus) supplies bindings that mutate only its own DiagramDocument, so the
 * very same bar renders and behaves identically in both scopes (#89).
 */
export interface NodeBarScope {
  nodes: Record<string, NeuroNode>;
  zoom: number;
  updateNodeData: (id: string, patch: Partial<NodeStyle> & Record<string, unknown>) => void;
  batchUpdateNodeData: (ids: string[], patch: Partial<NodeStyle> & Record<string, unknown>) => void;
  bringToFront: (ids: string[]) => void;
  sendToBack: (ids: string[]) => void;
  bringForward: (ids: string[]) => void;
  sendBackward: (ids: string[]) => void;
  deleteNodes: (ids: string[]) => void;
  setNodeLocked: (id: string, locked: boolean) => void;
  batchSetNodeLocked: (ids: string[], locked: boolean) => void;
  groupSelectedNodes: () => void;
  ungroupNodes: (groupId: string) => void;
  alignSelectedNodes: (action: AlignmentActionType) => void;
  /** Frame Layout direction (Diagram only, #95); `undefined` = inherit the Diagram's direction. */
  setFrameLayoutDirection?: (frameId: string, direction: DiagramOrientation | undefined) => void;
  /** Logical Group border/background styling (Page and Diagram). */
  supportsGroupStyle: boolean;
  /** Group styles of this scope (the Page reads its own page when omitted). */
  groupStyles?: Record<string, NodeStyle>;
  setGroupStyle?: (groupId: string, style: Partial<NodeStyle> | null) => void;
  /** Where this scope's Images live, for the AI image buttons (#291); the Page when omitted. */
  imageScope?: ImageScope;
}

export interface NodeFloatingActionBarProps {
  nodeId?: string;
  nodeIds?: string[];
  isStacked?: boolean;
  onDragHandleMouseDown?: (e: React.MouseEvent) => void;
  /** When provided, the bar operates on this scope instead of the Page store. */
  scope?: NodeBarScope;
  /** `below` flips the bar under the object when there is no room above it. */
  placement?: 'above' | 'below';
}

const COLOR_SWATCHES = [
  { label: 'Transparent', value: 'transparent' },
  { label: 'White', value: '#ffffff' },
  { label: 'Slate', value: '#e2e8f0' },
  { label: 'Dark Slate', value: '#1e293b' },
  { label: 'Cyan', value: '#06b6d4' },
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Blue', value: '#3b82f6' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Rose', value: '#f43f5e' },
];

const TEXT_COLOR_SWATCHES = [
  { label: 'Dark', value: '#0f172a' },
  { label: 'Light', value: '#f8fafc' },
  { label: 'Slate', value: '#475569' },
  { label: 'Cyan', value: '#06b6d4' },
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Emerald', value: '#10b981' },
  { label: 'Amber', value: '#f59e0b' },
  { label: 'Rose', value: '#f43f5e' },
];

const STROKE_WIDTH_OPTIONS = [0, 1, 1.5, 2, 3, 4];

const FONT_SIZE_OPTIONS: { label: string; value: number }[] = [
  { label: 'S', value: 12 },
  { label: 'M', value: 14 },
  { label: 'L', value: 18 },
  { label: 'XL', value: 24 },
];

const TEXT_ALIGN_OPTIONS: { value: 'left' | 'center' | 'right'; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: 'left', get label() { return messages().nodeBar.alignLeft; }, icon: AlignLeft },
  { value: 'center', get label() { return messages().nodeBar.alignCenter; }, icon: AlignCenter },
  { value: 'right', get label() { return messages().nodeBar.alignRight; }, icon: AlignRight },
];

const VERTICAL_ALIGN_OPTIONS: { value: VerticalAlign; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { value: 'top', get label() { return messages().nodeBar.alignTop; }, icon: AlignStartHorizontal },
  { value: 'middle', get label() { return messages().nodeBar.alignMiddle; }, icon: AlignCenterHorizontal },
  { value: 'bottom', get label() { return messages().nodeBar.alignBottom; }, icon: AlignEndHorizontal },
];

function normalizeHexColor(value: string): string {
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(value);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  }
  return '#0f172a';
}

export interface TextStylePaletteProps {
  color: string;
  fontSize: number;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: VerticalAlign;
  /** Current weight; the Bold toggle shows only where the text can be bold (omit elsewhere). */
  fontWeight?: 'normal' | 'bold';
  isDark: boolean;
  onApplyStyle: (patch: Partial<NodeStyle>) => void;
  onClose: () => void;
  embedded?: boolean;
}

export const TextStylePalette: React.FC<TextStylePaletteProps> = ({
  color,
  fontSize,
  textAlign,
  verticalAlign,
  fontWeight,
  isDark,
  onApplyStyle,
  onClose,
  embedded = false,
}) => {
  const m = useMessages();
  const [fontSizeDraft, setFontSizeDraft] = useState(String(fontSize));

  React.useEffect(() => {
    setFontSizeDraft(String(fontSize));
  }, [fontSize]);

  const commitFontSize = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      setFontSizeDraft(String(fontSize));
      return;
    }
    const clamped = clampFontSize(parsed, fontSize);
    setFontSizeDraft(String(clamped));
    onApplyStyle({ fontSize: clamped });
  };

  return (
    <div
      className={
        embedded
          ? 'flex flex-col gap-2'
          : `absolute top-full left-0 mt-1 p-2 w-52 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
              isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
            }`
      }
      data-testid="style-text-palette"
    >
      {/* Preset Text Color Swatches + Custom Color Picker */}
      <div className="grid grid-cols-4 gap-1.5">
        {TEXT_COLOR_SWATCHES.map((sw) => (
          <button
            key={sw.value}
            type="button"
            title={colorName(m, sw.label)}
            data-testid={`text-color-${sw.label.toLowerCase()}`}
            onClick={() => {
              onApplyStyle({ color: sw.value });
              onClose();
            }}
            className={`w-6 h-6 rounded-md border cursor-pointer transition hover:scale-110 ${
              color === sw.value ? 'ring-2 ring-cyan-400' : 'border-slate-400/50'
            }`}
            style={{ backgroundColor: sw.value }}
          />
        ))}
      </div>
      <label
        className={`flex items-center justify-between gap-2 pt-1 border-t border-slate-700/30 text-[10px] cursor-pointer ${
          isDark ? 'text-slate-300' : 'text-slate-600'
        }`}
      >
        <span>{m.nodeBar.customColor}</span>
        <input
          type="color"
          aria-label={m.nodeBar.customTextColor}
          data-testid="text-color-custom"
          value={normalizeHexColor(color)}
          onChange={(e) => onApplyStyle({ color: e.target.value })}
          className="w-7 h-5 p-0 border border-slate-400/50 rounded bg-transparent cursor-pointer"
        />
      </label>

      {/* Font Size: S/M/L/XL Presets + -/+ Stepper & Numeric Input (10~72px) */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-700/30">
        <div className="flex items-center gap-1">
          {FONT_SIZE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              title={m.nodeBar.fontSizeOption(opt.label, opt.value)}
              data-testid={`font-size-${opt.value}`}
              onClick={() => onApplyStyle({ fontSize: opt.value })}
              className={`flex-1 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition ${
                fontSize === opt.value
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={m.nodeBar.decreaseFont}
            data-testid="font-size-decrease"
            onClick={() => onApplyStyle({ fontSize: clampFontSize(fontSize - 1, fontSize) })}
            disabled={fontSize <= FONT_SIZE_MIN}
            className={`w-6 h-6 rounded text-xs font-bold flex items-center justify-center cursor-pointer transition disabled:opacity-40 ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            -
          </button>
          <input
            type="number"
            min={FONT_SIZE_MIN}
            max={FONT_SIZE_MAX}
            aria-label={m.nodeBar.fontSizePx}
            data-testid="font-size-input"
            value={fontSizeDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setFontSizeDraft(raw);
              const parsed = Number(raw);
              if (Number.isFinite(parsed) && parsed >= FONT_SIZE_MIN && parsed <= FONT_SIZE_MAX) {
                onApplyStyle({ fontSize: Math.round(parsed) });
              }
            }}
            onBlur={() => commitFontSize(fontSizeDraft)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                commitFontSize(fontSizeDraft);
              }
            }}
            className={`flex-1 min-w-0 h-6 px-1.5 rounded border text-center text-[11px] font-mono outline-none ${
              isDark
                ? 'bg-slate-950 border-slate-700 text-slate-100 focus:border-cyan-400'
                : 'bg-white border-slate-300 text-slate-800 focus:border-cyan-500'
            }`}
          />
          <button
            type="button"
            title={m.nodeBar.increaseFont}
            data-testid="font-size-increase"
            onClick={() => onApplyStyle({ fontSize: clampFontSize(fontSize + 1, fontSize) })}
            disabled={fontSize >= FONT_SIZE_MAX}
            className={`w-6 h-6 rounded text-xs font-bold flex items-center justify-center cursor-pointer transition disabled:opacity-40 ${
              isDark
                ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            +
          </button>
        </div>
      </div>

      {/* 6-Way Alignment: Horizontal (Left/Center/Right) x Vertical (Top/Middle/Bottom) */}
      <div className="flex flex-col gap-1 pt-1 border-t border-slate-700/30">
        <div className="flex items-center gap-1">
          {fontWeight !== undefined && (
            <button
              type="button"
              title={m.nodeBar.bold}
              aria-label={m.nodeBar.bold}
              aria-pressed={fontWeight === 'bold'}
              data-testid="text-bold"
              onClick={() => onApplyStyle({ fontWeight: fontWeight === 'bold' ? 'normal' : 'bold' })}
              className={`flex-1 py-1 rounded flex items-center justify-center cursor-pointer transition ${
                fontWeight === 'bold'
                  ? 'bg-cyan-500 text-slate-950'
                  : isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
          )}
          {TEXT_ALIGN_OPTIONS.map((opt) => {
            const AlignIcon = opt.icon;
            return (
              <button
                key={opt.value}
                type="button"
                title={opt.label}
                data-testid={`text-align-${opt.value}`}
                onClick={() => onApplyStyle({ textAlign: opt.value })}
                className={`flex-1 py-1 rounded flex items-center justify-center cursor-pointer transition ${
                  textAlign === opt.value
                    ? 'bg-cyan-500 text-slate-950'
                    : isDark
                    ? 'hover:bg-slate-800 text-slate-300'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <AlignIcon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1">
          {VERTICAL_ALIGN_OPTIONS.map((opt) => {
            const VAlignIcon = opt.icon;
            return (
              <button
                key={opt.value}
                type="button"
                title={opt.label}
                data-testid={`vertical-align-${opt.value}`}
                onClick={() => onApplyStyle({ verticalAlign: opt.value })}
                className={`flex-1 py-1 rounded flex items-center justify-center cursor-pointer transition ${
                  verticalAlign === opt.value
                    ? 'bg-cyan-500 text-slate-950'
                    : isDark
                    ? 'hover:bg-slate-800 text-slate-300'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <VAlignIcon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const DistributeHorizontalIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    className={className}
    aria-hidden="true"
  >
    <line x1="5" y1="4" x2="5" y2="20" />
    <line x1="12" y1="4" x2="12" y2="20" />
    <line x1="19" y1="4" x2="19" y2="20" />
  </svg>
);

export const DistributeVerticalIcon: React.FC<{ className?: string }> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    className={className}
    aria-hidden="true"
  >
    <line x1="4" y1="5" x2="20" y2="5" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="19" x2="20" y2="19" />
  </svg>
);

const OPACITY_PRESETS = [0.25, 0.5, 0.75, 1];

/** The outlines offered by hand; Canvas Tools offer exactly these too. */
export const NODE_BAR_SHAPE_ITEMS: { type: ShapeType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { type: 'rectangle', get label() { return messages().nodeBar.shapeRectangle; }, icon: Square },
  { type: 'rounded', get label() { return messages().nodeBar.shapeRounded; }, icon: RectangleHorizontal },
  { type: 'circle', get label() { return messages().nodeBar.shapeCircle; }, icon: Circle },
  { type: 'diamond', get label() { return messages().nodeBar.shapeDiamond; }, icon: Diamond },
  { type: 'cylinder', get label() { return messages().nodeBar.shapeCylinder; }, icon: Database },
  { type: 'hexagon', get label() { return messages().nodeBar.shapeHexagon; }, icon: Hexagon },
  { type: 'pill', get label() { return messages().nodeBar.shapePill; }, icon: Pill },
  { type: 'subroutine', get label() { return messages().nodeBar.shapeSubroutine; }, icon: Columns3 },
];

const LINE_STYLE_OPTIONS: { value: 'solid' | 'dashed' | 'dotted'; label: string }[] = [
  { value: 'solid', get label() { return messages().nodeBar.solid; }, },
  { value: 'dashed', get label() { return messages().nodeBar.dashed; }, },
  { value: 'dotted', get label() { return messages().nodeBar.dotted; }, },
];

const ARROW_SIZE_OPTIONS: { label: string; value: number }[] = [
  { label: 'S', value: 6 },
  { label: 'M', value: 10 },
  { label: 'L', value: 14 },
  { label: 'XL', value: 18 },
];

export interface ImageCaptionPaletteProps {
  captionPosition: ImageCaptionPosition;
  textAlign: 'left' | 'center' | 'right';
  captionOverflow: ImageCaptionOverflow;
  isDark: boolean;
  onApply: (patch: Partial<NeuroNodeData>) => void;
}

export const ImageCaptionPalette: React.FC<ImageCaptionPaletteProps> = ({
  captionPosition,
  textAlign,
  captionOverflow,
  isDark,
  onApply,
}) => {
  const m = useMessages();
  const activeBtn = 'bg-cyan-500 text-slate-950 font-semibold';
  const idleBtn = isDark
    ? 'hover:bg-slate-800 text-slate-300 bg-slate-800/50'
    : 'hover:bg-slate-100 text-slate-700 bg-slate-100/70';

  return (
    <div
      className={`absolute top-full left-0 mt-1 p-2.5 w-56 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
        isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
      }`}
      data-testid="image-caption-menu"
    >
      <div className="flex flex-col gap-1">
        <span className="text-[10px] font-medium opacity-70">{m.nodeBar.position}</span>
        <div className="flex items-center gap-1">
          {(['top', 'bottom'] as ImageCaptionPosition[]).map((pos) => (
            <button
              key={pos}
              type="button"
              data-testid={`caption-position-${pos}`}
              onClick={() => onApply({ captionPosition: pos })}
              className={`flex-1 py-1 rounded text-[10px] capitalize cursor-pointer transition ${
                captionPosition === pos ? activeBtn : idleBtn
              }`}
            >
              {pos === 'top' ? m.nodeBar.captionTop : m.nodeBar.captionBottom}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1 pt-1 border-t border-slate-700/30">
        <span className="text-[10px] font-medium opacity-70">{m.nodeBar.alignment}</span>
        <div className="flex items-center gap-1">
          {TEXT_ALIGN_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            return (
              <button
                key={opt.value}
                type="button"
                title={opt.label}
                data-testid={`caption-align-${opt.value}`}
                onClick={() => onApply({ textAlign: opt.value })}
                className={`flex-1 py-1 rounded flex items-center justify-center cursor-pointer transition ${
                  textAlign === opt.value ? activeBtn : idleBtn
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1 pt-1 border-t border-slate-700/30">
        <span className="text-[10px] font-medium opacity-70">{m.nodeBar.overflow}</span>
        <div className="flex items-center gap-1">
          {(['truncate', 'wrap', 'visible'] as ImageCaptionOverflow[]).map((mode) => (
            <button
              key={mode}
              type="button"
              data-testid={`caption-overflow-${mode}`}
              onClick={() => onApply({ captionOverflow: mode })}
              className={`flex-1 py-1 rounded text-[10px] capitalize cursor-pointer transition ${
                captionOverflow === mode ? activeBtn : idleBtn
              }`}
            >
              {{ truncate: m.nodeBar.overflowTruncate, wrap: m.nodeBar.overflowWrap, visible: m.nodeBar.overflowVisible }[mode]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const ROTATION_PRESET_ANGLES = [0, 30, 45, 60, 90];

export const NodeFloatingActionBar: React.FC<NodeFloatingActionBarProps> = ({
  nodeId,
  nodeIds,
  isStacked = false,
  onDragHandleMouseDown: externalDragHandleMouseDown,
  scope,
  placement = 'above',
}) => {
  const m = useMessages();
  const store_nodes = useProjectStore((s) => s.nodes);
  const pages = useProjectStore((s) => s.pages);
  const activePageId = useProjectStore((s) => s.activePageId);
  const store_updateNodeData = useProjectStore((s) => s.updateNodeData);
  const store_batchUpdateNodeData = useProjectStore((s) => s.batchUpdateNodeData);
  const store_bringToFront = useProjectStore((s) => s.bringToFront);
  const store_sendToBack = useProjectStore((s) => s.sendToBack);
  const store_bringForward = useProjectStore((s) => s.bringForward);
  const store_sendBackward = useProjectStore((s) => s.sendBackward);
  const store_deleteNodes = useProjectStore((s) => s.deleteNodes);
  const store_setNodeLocked = useProjectStore((s) => s.setNodeLocked);
  const store_batchSetNodeLocked = useProjectStore((s) => s.batchSetNodeLocked);
  const store_groupSelectedNodes = useProjectStore((s) => s.groupSelectedNodes);
  const store_ungroupNodes = useProjectStore((s) => s.ungroupNodes);
  const store_setGroupStyle = useProjectStore((s) => s.setGroupStyle);
  const setGroupStyle = scope?.setGroupStyle ?? store_setGroupStyle;
  const store_alignSelectedNodes = useProjectStore((s) => s.alignSelectedNodes);
  const themeMode = useProjectStore((s) => s.themeMode);
  const storeCanvasZoom = useProjectStore((s) => s.pages[s.activePageId]?.viewport?.zoom ?? 1);
  const nodes = scope?.nodes ?? store_nodes;
  const updateNodeData = scope?.updateNodeData ?? store_updateNodeData;
  const batchUpdateNodeData = scope?.batchUpdateNodeData ?? store_batchUpdateNodeData;
  const bringToFront = scope?.bringToFront ?? store_bringToFront;
  const sendToBack = scope?.sendToBack ?? store_sendToBack;
  const bringForward = scope?.bringForward ?? store_bringForward;
  const sendBackward = scope?.sendBackward ?? store_sendBackward;
  const deleteNodes = scope?.deleteNodes ?? store_deleteNodes;
  const setNodeLocked = scope?.setNodeLocked ?? store_setNodeLocked;
  const batchSetNodeLocked = scope?.batchSetNodeLocked ?? store_batchSetNodeLocked;
  const groupSelectedNodes = scope?.groupSelectedNodes ?? store_groupSelectedNodes;
  const ungroupNodes = scope?.ungroupNodes ?? store_ungroupNodes;
  const alignSelectedNodes = scope?.alignSelectedNodes ?? store_alignSelectedNodes;
  const canvasZoom = scope?.zoom ?? storeCanvasZoom;
  const supportsGroupStyle = scope ? scope.supportsGroupStyle : true;
  const setFrameLayoutDirection = scope?.setFrameLayoutDirection;

  const [openMenu, setOpenMenu] = useState<'shape' | 'bg' | 'text' | 'stroke' | 'arrows' | 'rotation' | 'opacity' | 'groupStyle' | 'align' | 'caption' | 'frameLayout' | null>(null);
  const toggleMenu = (menu: 'shape' | 'bg' | 'text' | 'stroke' | 'arrows' | 'rotation' | 'opacity' | 'groupStyle' | 'align' | 'caption' | 'frameLayout') =>
    setOpenMenu((prev) => (prev === menu ? null : menu));

  // Resolve target nodes (either from multi-selection nodeIds or single nodeId)
  const targetIds = useMemo(() => {
    if (nodeIds && nodeIds.length > 0) return nodeIds;
    if (nodeId) return [nodeId];
    return [];
  }, [nodeId, nodeIds]);

  const targetNodes = useMemo(() => {
    const liveNodes = useProjectStore.getState().nodes;
    return targetIds
      .map((id) => nodes[id] ?? liveNodes[id])
      .filter((n): n is NeuroNode => Boolean(n));
  }, [targetIds, nodes]);

  const primaryNode = targetNodes[0];
  const primaryNodePos = primaryNode?.position ?? { x: 0, y: 0 };
  const {
    isLocked: isSingleBarLocked,
    offsetFromAnchor: singleBarOffset,
    onDragHandleMouseDown: singleDragHandleMouseDown,
  } = useDraggableFloatingBar({
    anchor: primaryNodePos,
    zoom: canvasZoom,
  });

  if (targetNodes.length === 0) return null;

  const isMulti = targetNodes.length > 1;
  const activeDragHandleMouseDown = isStacked
    ? externalDragHandleMouseDown
    : singleDragHandleMouseDown;
  const isDark = themeMode === 'dark';

  const applyStylePatch = (patch: Partial<NodeStyle>) => {
    if (isMulti) {
      batchUpdateNodeData(targetIds, patch);
    } else {
      updateNodeData(targetIds[0], patch);
    }
  };

  const currentBg = primaryNode?.data?.backgroundColor || '#ffffff';
  const currentTextColor = primaryNode?.data?.color || '#0f172a';
  const currentStrokeColor = primaryNode?.data?.borderColor ?? primaryNode?.data?.style?.borderColor ?? '#94a3b8';
  const currentStrokeWidth = primaryNode?.data?.borderWidth ?? primaryNode?.data?.style?.borderWidth ?? 1.5;
  const currentBorderStyle = primaryNode?.data?.borderStyle ?? primaryNode?.data?.style?.borderStyle ?? 'solid';
  const currentArrowStart = Boolean(primaryNode?.data?.arrowStart ?? primaryNode?.data?.style?.arrowStart);
  const currentArrowEnd = Boolean(primaryNode?.data?.arrowEnd ?? primaryNode?.data?.style?.arrowEnd);
  const currentArrowSize = primaryNode?.data?.arrowSize ?? primaryNode?.data?.style?.arrowSize ?? 10;
  const currentRotation = primaryNode?.data?.rotation ?? primaryNode?.data?.style?.rotation ?? 0;
  const currentFontSize = primaryNode?.data?.fontSize ?? primaryNode?.data?.style?.fontSize ?? 14;
  const currentTextAlign = primaryNode?.data?.textAlign ?? primaryNode?.data?.style?.textAlign ?? 'center';
  const currentVerticalAlign = primaryNode?.data?.verticalAlign ?? primaryNode?.data?.style?.verticalAlign ?? 'middle';
  const currentOpacity = primaryNode?.data?.opacity ?? primaryNode?.data?.style?.opacity ?? 1;
  // Only Shapes and Text draw a bold label, so the Bold toggle is offered only for them.
  const canBold = targetNodes.every((n) => n.type === 'shape' || n.type === 'text');
  const currentFontWeight = primaryNode?.data?.fontWeight ?? primaryNode?.data?.style?.fontWeight ?? 'normal';

  // Lock status resolution
  const isAllLocked = targetNodes.every((n) => Boolean(n.locked || n.data?.locked));
  const nextLocked = !isAllLocked;

  // Group status resolution
  const firstGid = targetNodes[0]?.groupId || targetNodes[0]?.data?.groupId;
  const isAllGrouped = Boolean(firstGid) && targetNodes.every((n) => (n.groupId || n.data?.groupId) === firstGid);

  // Shape & Line resolution
  const shapeNodes = targetNodes.filter((n) => n.type === 'shape' || !n.type);
  const hasShapeNodes = shapeNodes.length > 0;
  const hasLineNodes = targetNodes.some((n) => n.type === 'line');
  const isOnlyLineNodes = hasLineNodes && targetNodes.every((n) => n.type === 'line');
  const hasImageNodes = targetNodes.some((n) => n.type === 'image');
  // #288/#291: the Page's Images, or those of the Diagram this bar is bound to
  const aiImageScope: ImageScope | undefined = scope ? scope.imageScope : PAGE_SCOPE;
  const primaryCaptionConfig = resolveImageCaptionConfig(primaryNode?.data);
  const firstShape = shapeNodes[0]?.data?.shapeType || 'rounded';
  const isUniformShape = shapeNodes.every((n) => (n.data?.shapeType || 'rounded') === firstShape);
  const currentShape = isUniformShape ? firstShape : 'shapes';

  // Shared placement (#96): flip / offset the bar so it never covers the object's own handles or caption.
  const fabPlacement = resolveFabPlacement(
    computeFabClearance({
      type: primaryNode?.type,
      width: primaryNode?.width ?? primaryNode?.measured?.width,
      height: primaryNode?.height ?? primaryNode?.measured?.height,
      data: primaryNode?.data as Record<string, any> | undefined,
    }),
    placement === 'below' ? 'below' : undefined
  );

  const positionClasses = isStacked
    ? 'flex items-center gap-1 px-2 py-1 rounded-xl shadow-2xl border transition-colors select-none pointer-events-auto'
    : 'absolute left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1 rounded-xl shadow-2xl border transition-colors select-none pointer-events-auto';

  const sideStyle: React.CSSProperties = isStacked
    ? {}
    : fabPlacement.side === 'below'
    ? { top: `calc(100% + ${12 + fabPlacement.offset}px)` }
    : { top: -(48 + fabPlacement.offset) };

  const singleBarStyle: React.CSSProperties =
    !isStacked && isSingleBarLocked
      ? {
          ...sideStyle,
          zIndex: 999999,
          transform: `translate(${singleBarOffset.x}px, ${singleBarOffset.y}px)`,
        }
      : { ...sideStyle, zIndex: 999999 };

  return (
    <div
      className={`nodrag nopan ${positionClasses} z-[999999] ${
        isDark
          ? 'bg-slate-900 border-slate-700 text-slate-100'
          : 'bg-white border-slate-200 text-slate-800 shadow-slate-200/50'
      }`}
      style={singleBarStyle}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      data-testid="node-floating-action-bar"
      data-is-multi={isMulti ? 'true' : 'false'}
    >
      {activeDragHandleMouseDown && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={activeDragHandleMouseDown}
          title={m.nodeBar.dragToolbar}
          aria-label={m.nodeBar.dragToolbar}
          className="nodrag nopan cursor-grab active:cursor-grabbing p-0.5 -ml-0.5 text-slate-400 hover:text-cyan-400 transition shrink-0"
          data-testid="floating-bar-drag-handle"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
      )}
      {/* 0. Lock Toggle - Single or Batch */}
      <button
        type="button"
        onClick={() => {
          if (isMulti) {
            batchSetNodeLocked(targetIds, nextLocked);
          } else {
            setNodeLocked(targetIds[0], nextLocked);
          }
        }}
        title={isAllLocked ? m.nodeBar.lockedTitle : m.nodeBar.unlockedTitle}
        className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[11px] font-medium cursor-pointer transition ${
          isAllLocked
            ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 border border-amber-500/40'
            : isDark
            ? 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
        }`}
        data-testid="toggle-node-lock"
      >
        {isAllLocked ? (
          <>
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            <span>{m.nodeBar.locked}</span>
          </>
        ) : (
          <>
            <Unlock className="w-3.5 h-3.5 text-slate-400" />
            <span>{m.nodeBar.lock}</span>
          </>
        )}
      </button>

      <div className={`w-[1px] h-4 ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />

      {/* 1. Shape Switcher - Batch applies to all selected nodes */}
      {hasShapeNodes && (
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('shape')}
            title={isMulti ? m.nodeBar.switchShapeMany(targetNodes.length) : m.nodeBar.switchShape}
            className={`p-1.5 rounded-lg flex items-center gap-1 text-xs font-medium cursor-pointer transition ${
              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            data-testid="action-switch-shape"
          >
            {isUniformShape ? (
              <Square className="w-3.5 h-3.5 text-cyan-500" />
            ) : (
              <Shapes className="w-3.5 h-3.5 text-cyan-500" />
            )}
            <span className="capitalize text-[11px]">{currentShape}</span>
          </button>

          {openMenu === 'shape' && (
            <div
              className={`absolute top-full left-0 mt-1 py-1 w-36 rounded-lg shadow-xl border z-[100000] grid grid-cols-1 gap-0.5 ${
                isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
              }`}
            >
              {NODE_BAR_SHAPE_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => {
                      if (isMulti) {
                        batchUpdateNodeData(targetIds, { shapeType: item.type });
                      } else {
                        updateNodeData(targetIds[0], { shapeType: item.type });
                      }
                      setOpenMenu(null);
                    }}
                    className={`flex items-center gap-2 px-2.5 py-1 text-xs text-left cursor-pointer transition ${
                      currentShape === item.type
                        ? 'bg-cyan-500/15 text-cyan-500 font-semibold'
                        : isDark
                        ? 'hover:bg-slate-800 text-slate-300'
                        : 'hover:bg-slate-100 text-slate-700'
                    }`}
                    data-testid={`shape-option-${item.type}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 1.5 Style Controls: Background Color, Text Color, Stroke/Line Color & Width */}
      {!isOnlyLineNodes && (
        <>
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('bg')}
              title={m.nodeBar.backgroundColor}
              data-testid="action-style-bg"
              className={`p-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span
                className="w-2.5 h-2.5 rounded-full border border-slate-400"
                style={{ backgroundColor: currentBg === 'transparent' ? 'transparent' : currentBg }}
              />
            </button>
            {openMenu === 'bg' && (
              <div
                className={`absolute top-full left-0 mt-1 p-2 w-44 rounded-lg shadow-xl border z-[100000] grid grid-cols-5 gap-1.5 ${
                  isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                }`}
                data-testid="style-bg-palette"
              >
                {COLOR_SWATCHES.map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    title={colorName(m, sw.label)}
                    data-testid={`bg-color-${sw.label.toLowerCase().replace(/\s+/g, '-')}`}
                    onClick={() => {
                      applyStylePatch({ backgroundColor: sw.value });
                      setOpenMenu(null);
                    }}
                    className={`w-6 h-6 rounded-md border cursor-pointer transition hover:scale-110 ${
                      currentBg === sw.value ? 'ring-2 ring-cyan-400' : 'border-slate-400/50'
                    }`}
                    style={{
                      backgroundColor: sw.value === 'transparent' ? 'transparent' : sw.value,
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('text')}
              title={m.nodeBar.textColor}
              data-testid="action-style-text"
              className={`p-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span
                className="w-2.5 h-1 rounded-full"
                style={{ backgroundColor: currentTextColor }}
              />
            </button>
            {openMenu === 'text' && (
              <TextStylePalette
                color={currentTextColor}
                fontSize={currentFontSize}
                textAlign={currentTextAlign}
                verticalAlign={currentVerticalAlign}
                fontWeight={canBold ? currentFontWeight : undefined}
                isDark={isDark}
                onApplyStyle={applyStylePatch}
                onClose={() => setOpenMenu(null)}
              />
            )}
          </div>
        </>
      )}

      <div className="relative">
        <button
          type="button"
          onClick={() => toggleMenu('stroke')}
          title={isOnlyLineNodes ? m.nodeBar.lineColorWidth : m.nodeBar.strokeColorWidth}
          data-testid="action-style-stroke"
          className={`p-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition ${
            isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
          }`}
        >
          <PenTool className="w-3.5 h-3.5" />
          <span className="text-[10px] font-mono">{currentStrokeWidth}px</span>
        </button>
        {openMenu === 'stroke' && (
          <div
            className={`absolute top-full left-0 mt-1 p-2 w-48 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
              isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
            }`}
            data-testid="style-stroke-menu"
          >
            <div className="grid grid-cols-5 gap-1.5">
              {COLOR_SWATCHES.map((sw) => (
                <button
                  key={sw.value}
                  type="button"
                  title={m.nodeBar.strokeColor(colorName(m, sw.label))}
                  data-testid={`stroke-color-${sw.label.toLowerCase().replace(/\s+/g, '-')}`}
                  onClick={() => {
                    applyStylePatch({ borderColor: sw.value });
                    setOpenMenu(null);
                  }}
                  className={`w-6 h-6 rounded-md border cursor-pointer transition hover:scale-110 ${
                    currentStrokeColor === sw.value ? 'ring-2 ring-cyan-400' : 'border-slate-400/50'
                  }`}
                  style={{
                    backgroundColor: sw.value === 'transparent' ? 'transparent' : sw.value,
                  }}
                />
              ))}
            </div>
            <div className="flex items-center gap-1 pt-1 border-t border-slate-700/30">
              {STROKE_WIDTH_OPTIONS.map((w) => (
                <button
                  key={w}
                  type="button"
                  data-testid={`stroke-width-${w}`}
                  onClick={() => {
                    applyStylePatch({ borderWidth: w });
                    setOpenMenu(null);
                  }}
                  className={`flex-1 py-0.5 rounded text-[10px] font-mono cursor-pointer transition ${
                    currentStrokeWidth === w
                      ? 'bg-cyan-500 text-slate-950 font-bold'
                      : isDark
                      ? 'hover:bg-slate-800 text-slate-300'
                      : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 pt-1 border-t border-slate-700/30">
              {LINE_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`stroke-style-${opt.value}`}
                  onClick={() => {
                    applyStylePatch({ borderStyle: opt.value });
                    setOpenMenu(null);
                  }}
                  className={`flex-1 py-0.5 rounded text-[10px] font-medium cursor-pointer transition ${
                    currentBorderStyle === opt.value
                      ? 'bg-cyan-500 text-slate-950 font-bold'
                      : isDark
                      ? 'hover:bg-slate-800 text-slate-300'
                      : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* #288: an AI-generated Image on the Page can be generated again; a locked one cannot */}
      {aiImageScope && !isMulti && canRegenerateImage(primaryNode) && (
        <button
          type="button"
          disabled={isAllLocked}
          onClick={() => void requestRegenerateImage(aiImageScope!, targetIds[0])}
          title={isAllLocked ? m.aiImagePending.lockedTitle : m.aiImagePending.regenerateTitle}
          data-testid="action-image-regenerate"
          className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[11px] font-medium cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-40 ${
            isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
          }`}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{m.aiImagePending.regenerate}</span>
        </button>
      )}

      {/* #289: any Image on the Page (imported or generated) can be edited with AI; a locked one cannot */}
      {aiImageScope && !isMulti && canEditImage(primaryNode) && (
        <button
          type="button"
          disabled={isAllLocked}
          onClick={() => openEditImageDialog({ scope: aiImageScope!, nodeId: targetIds[0] })}
          title={isAllLocked ? m.aiImagePending.lockedTitle : m.aiImageEdit.editTitle}
          data-testid="action-image-edit"
          className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[11px] font-medium cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-40 ${
            isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>{m.aiImageEdit.edit}</span>
        </button>
      )}

      {hasImageNodes && (
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('caption')}
            title={m.nodeBar.imageCaption}
            data-testid="action-image-caption"
            className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[11px] font-medium cursor-pointer transition ${
              openMenu === 'caption'
                ? 'bg-cyan-500/20 text-cyan-400'
                : isDark
                ? 'hover:bg-slate-800 text-slate-300'
                : 'hover:bg-slate-100 text-slate-700'
            }`}
          >
            <span>{m.nodeBar.caption}</span>
          </button>
          {openMenu === 'caption' && (
            <ImageCaptionPalette
              captionPosition={primaryCaptionConfig.captionPosition}
              textAlign={primaryCaptionConfig.textAlign}
              captionOverflow={primaryCaptionConfig.captionOverflow}
              isDark={isDark}
              onApply={(patch) => {
                if (isMulti) {
                  batchUpdateNodeData(targetIds, patch);
                } else {
                  updateNodeData(targetIds[0], patch);
                }
              }}
            />
          )}
        </div>
      )}

      {hasLineNodes && (
        <>
          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('arrows')}
              title={m.nodeBar.lineArrows}
              data-testid="action-line-arrows"
              className={`p-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition ${
                currentArrowStart || currentArrowEnd
                  ? 'bg-cyan-500/20 text-cyan-400'
                  : isDark
                  ? 'hover:bg-slate-800 text-slate-300'
                  : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {currentArrowStart && currentArrowEnd ? (
                <ArrowLeftRight className="w-3.5 h-3.5" />
              ) : (
                <ArrowRight className="w-3.5 h-3.5" />
              )}
            </button>
            {openMenu === 'arrows' && (
              <div
                className={`absolute top-full left-0 mt-1 p-2 w-48 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
                  isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                }`}
                data-testid="line-arrows-menu"
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="line-arrow-start"
                    onClick={() => applyStylePatch({ arrowStart: !currentArrowStart })}
                    className={`flex-1 py-1 rounded text-[10px] font-medium cursor-pointer transition ${
                      currentArrowStart
                        ? 'bg-cyan-500 text-slate-950 font-bold'
                        : isDark
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {m.nodeBar.startArrow}
                  </button>
                  <button
                    type="button"
                    data-testid="line-arrow-end"
                    onClick={() => applyStylePatch({ arrowEnd: !currentArrowEnd })}
                    className={`flex-1 py-1 rounded text-[10px] font-medium cursor-pointer transition ${
                      currentArrowEnd
                        ? 'bg-cyan-500 text-slate-950 font-bold'
                        : isDark
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {m.nodeBar.endArrow}
                  </button>
                </div>
                <div className="flex items-center gap-1 pt-1 border-t border-slate-700/30">
                  <span className="text-[10px] opacity-70 mr-1">{m.nodeBar.size}</span>
                  {ARROW_SIZE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`line-arrow-size-${opt.value}`}
                      onClick={() => applyStylePatch({ arrowSize: opt.value })}
                      className={`flex-1 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition ${
                        currentArrowSize === opt.value
                          ? 'bg-cyan-500 text-slate-950 font-bold'
                          : isDark
                          ? 'hover:bg-slate-800 text-slate-300'
                          : 'hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => toggleMenu('rotation')}
              title={m.nodeBar.rotation}
              data-testid="action-line-rotation"
              className={`px-1.5 py-1 rounded-lg flex items-center gap-1 text-[10px] font-mono cursor-pointer transition ${
                isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{currentRotation}°</span>
            </button>
            {openMenu === 'rotation' && (
              <div
                className={`absolute top-full left-0 mt-1 p-2 w-52 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
                  isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
                }`}
                data-testid="line-rotation-menu"
              >
                <div className="flex items-center gap-1">
                  {ROTATION_PRESET_ANGLES.map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      data-testid={`line-rotation-${deg}`}
                      onClick={() => {
                        applyStylePatch({ rotation: deg });
                        setOpenMenu(null);
                      }}
                      className={`flex-1 py-0.5 rounded text-[10px] font-mono cursor-pointer transition ${
                        currentRotation === deg
                          ? 'bg-cyan-500 text-slate-950 font-bold'
                          : isDark
                          ? 'hover:bg-slate-800 text-slate-300'
                          : 'hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-700/30">
                  <span className="text-[10px] opacity-70">{m.nodeBar.angle}</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    value={currentRotation}
                    data-testid="line-rotation-input"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        applyStylePatch({ rotation: Math.max(-180, Math.min(180, Math.round(val))) });
                      }
                    }}
                    className={`w-16 px-1.5 py-0.5 rounded text-[11px] font-mono border outline-none ${
                      isDark
                        ? 'bg-slate-800 border-slate-700 text-slate-100'
                        : 'bg-slate-50 border-slate-300 text-slate-800'
                    }`}
                  />
                  <span className="text-[10px] opacity-70">°</span>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      <div className="relative">
        <button
          type="button"
          onClick={() => toggleMenu('opacity')}
          title={m.nodeBar.opacity}
          data-testid="action-style-opacity"
          className={`px-1.5 py-1 rounded-lg flex items-center gap-1 text-[10px] font-mono cursor-pointer transition ${
            isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
          }`}
        >
          {Math.round(currentOpacity * 100)}%
        </button>
        {openMenu === 'opacity' && (
          <div
            className={`absolute top-full left-0 mt-1 p-2 w-40 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
              isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
            }`}
            data-testid="style-opacity-menu"
          >
            <div className="flex items-center gap-1">
              {OPACITY_PRESETS.map((op) => (
                <button
                  key={op}
                  type="button"
                  data-testid={`opacity-preset-${Math.round(op * 100)}`}
                  onClick={() => {
                    applyStylePatch({ opacity: op });
                    setOpenMenu(null);
                  }}
                  className={`flex-1 py-0.5 rounded text-[10px] font-mono cursor-pointer transition ${
                    Math.abs(currentOpacity - op) < 0.01
                      ? 'bg-cyan-500 text-slate-950 font-bold'
                      : isDark
                      ? 'hover:bg-slate-800 text-slate-300'
                      : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  {Math.round(op * 100)}%
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={currentOpacity}
              data-testid="opacity-slider"
              onChange={(e) => applyStylePatch({ opacity: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>
        )}
      </div>

      <div className={`w-[1px] h-4 ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />

      {/* 2. Complete Z-Order Controls (Front, Up, Down, Back) */}
      <button
        type="button"
        onClick={() => bringToFront(targetIds)}
        title={isMulti ? m.nodeBar.bringToFrontMany(targetNodes.length) : m.nodeBar.bringToFront}
        className={`p-1.5 rounded-lg cursor-pointer transition ${
          isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
        }`}
        data-testid="action-bring-to-front"
      >
        <ArrowUpToLine className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => bringForward(targetIds)}
        title={m.nodeBar.bringForward}
        className={`p-1.5 rounded-lg cursor-pointer transition ${
          isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
        }`}
        data-testid="action-bring-forward"
      >
        <ArrowUp className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => sendBackward(targetIds)}
        title={m.nodeBar.sendBackward}
        className={`p-1.5 rounded-lg cursor-pointer transition ${
          isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
        }`}
        data-testid="action-send-backward"
      >
        <ArrowDown className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => sendToBack(targetIds)}
        title={isMulti ? m.nodeBar.sendToBackMany(targetNodes.length) : m.nodeBar.sendToBack}
        className={`p-1.5 rounded-lg cursor-pointer transition ${
          isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
        }`}
        data-testid="action-send-to-back"
      >
        <ArrowDownToLine className="w-3.5 h-3.5" />
      </button>

      {/* 3. Group / Ungroup & Group Style (FN-04) */}
      {isMulti && (
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('align')}
            title={m.nodeBar.alignDistribute}
            className={`p-1.5 rounded-lg flex items-center gap-1 cursor-pointer transition ${
              isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
            }`}
            data-testid="action-align-menu"
          >
            <AlignStartVertical className="w-3.5 h-3.5 text-cyan-500" />
            <span className="text-[11px] font-medium">{m.nodeBar.align}</span>
          </button>
          {openMenu === 'align' && (
            <div
              className={`absolute top-full left-0 mt-1 p-2 w-48 rounded-lg shadow-xl border z-[100000] flex flex-col gap-1.5 ${
                isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
              }`}
              data-testid="align-menu"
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
                    data-testid={action}
                    onClick={() => {
                      alignSelectedNodes(action as AlignmentActionType);
                      setOpenMenu(null);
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
                    data-testid={action}
                    onClick={() => {
                      alignSelectedNodes(action as AlignmentActionType);
                      setOpenMenu(null);
                    }}
                    className={`p-1.5 rounded-md flex items-center justify-center cursor-pointer transition ${
                      isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
              {targetNodes.length >= 3 && (
                <>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {m.nodeBar.distribute}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      title={m.nodeBar.distributeH}
                      data-testid="distribute-h"
                      onClick={() => {
                        alignSelectedNodes('distribute-h');
                        setOpenMenu(null);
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
                      data-testid="distribute-v"
                      onClick={() => {
                        alignSelectedNodes('distribute-v');
                        setOpenMenu(null);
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

      {/* Frame Layout direction (#95, Diagram only): inherit / TB / LR / BT / RL */}
      {!isMulti && primaryNode?.type === 'frame' && setFrameLayoutDirection && (
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('frameLayout')}
            title={m.nodeBar.frameDirection}
            data-testid="action-frame-layout"
            className={`px-1.5 py-1 rounded-lg flex items-center gap-1 text-[10px] font-mono cursor-pointer transition ${
              isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
            }`}
          >
            <Workflow className="w-3.5 h-3.5" />
            {primaryNode.data?.direction ?? m.nodeBar.inherit}
          </button>
          {openMenu === 'frameLayout' && (
            <div
              className={`absolute top-full left-0 mt-1 p-1.5 w-32 rounded-lg shadow-xl border z-[100000] flex flex-col gap-0.5 ${
                isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
              }`}
              data-testid="frame-layout-menu"
            >
              {([undefined, 'TB', 'LR', 'BT', 'RL'] as const).map((dir) => {
                const active = (primaryNode.data?.direction ?? undefined) === dir;
                return (
                  <button
                    key={dir ?? 'inherit'}
                    type="button"
                    data-testid={`frame-layout-${dir ?? 'inherit'}`}
                    onClick={() => {
                      setFrameLayoutDirection(primaryNode.id, dir);
                      setOpenMenu(null);
                    }}
                    className={`px-2 py-1 rounded text-[11px] text-left cursor-pointer transition ${
                      active
                        ? 'bg-cyan-500 text-slate-950 font-bold'
                        : isDark
                        ? 'hover:bg-slate-800 text-slate-300'
                        : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    {dir ?? m.nodeBar.inherit}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {isMulti && !isAllGrouped && (
        <button
          type="button"
          onClick={() => groupSelectedNodes()}
          title={m.nodeBar.group}
          className={`p-1.5 rounded-lg cursor-pointer transition ${
            isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="action-group-nodes"
        >
          <Group className="w-3.5 h-3.5 text-indigo-400" />
        </button>
      )}

      {isAllGrouped && firstGid && supportsGroupStyle && (
        <div className="relative">
          <button
            type="button"
            onClick={() => toggleMenu('groupStyle')}
            title={m.nodeBar.groupStyle}
            className={`p-1.5 rounded-lg cursor-pointer transition ${
              isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
            }`}
            data-testid="action-group-style"
          >
            <BoxSelect className="w-3.5 h-3.5 text-indigo-400" />
          </button>
          {openMenu === 'groupStyle' && (
            <div
              className={`absolute top-full right-0 mt-1 p-2.5 w-48 rounded-lg shadow-xl border z-[100000] flex flex-col gap-2 ${
                isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'
              }`}
              data-testid="group-style-menu"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {m.nodeBar.groupBackground}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {COLOR_SWATCHES.slice(0, 5).map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    title={colorName(m, sw.label)}
                    data-testid={`group-bg-${sw.label.toLowerCase().replace(/\s+/g, '-')}`}
                    onClick={() => {
                      const currentGroupStyle = (scope ? scope.groupStyles : pages[activePageId]?.groupStyles)?.[firstGid];
                      setGroupStyle(firstGid, {
                        ...currentGroupStyle,
                        backgroundColor: sw.value === 'transparent' ? 'transparent' : `${sw.value}26`,
                      });
                      setOpenMenu(null);
                    }}
                    className="w-6 h-6 rounded-md border border-slate-400/50 cursor-pointer hover:scale-110 transition"
                    style={{ backgroundColor: sw.value === 'transparent' ? 'transparent' : sw.value }}
                  />
                ))}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {m.nodeBar.groupBorder}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {COLOR_SWATCHES.slice(4, 9).map((sw) => (
                  <button
                    key={sw.value}
                    type="button"
                    title={colorName(m, sw.label)}
                    data-testid={`group-border-${sw.label.toLowerCase().replace(/\s+/g, '-')}`}
                    onClick={() => {
                      const currentGroupStyle = (scope ? scope.groupStyles : pages[activePageId]?.groupStyles)?.[firstGid];
                      setGroupStyle(firstGid, {
                        ...currentGroupStyle,
                        borderColor: sw.value,
                        borderWidth: currentGroupStyle?.borderWidth ?? 2,
                      });
                      setOpenMenu(null);
                    }}
                    className="w-6 h-6 rounded-md border border-slate-400/50 cursor-pointer hover:scale-110 transition"
                    style={{ backgroundColor: sw.value }}
                  />
                ))}
              </div>
              <button
                type="button"
                data-testid="group-style-reset"
                onClick={() => {
                  setGroupStyle(firstGid, null);
                  setOpenMenu(null);
                }}
                className="text-[10px] py-1 rounded bg-slate-500/15 hover:bg-slate-500/25 text-slate-400 cursor-pointer"
              >
                {m.nodeBar.resetTransparent}
              </button>
            </div>
          )}
        </div>
      )}

      {(isAllGrouped || (!isMulti && Boolean(firstGid))) && (
        <button
          type="button"
          onClick={() => {
            const targetGroupId = firstGid || targetIds[0];
            ungroupNodes(targetGroupId);
          }}
          title={m.nodeBar.ungroup}
          className={`p-1.5 rounded-lg cursor-pointer transition ${
            isDark ? 'hover:bg-slate-800 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
          }`}
          data-testid="action-ungroup-nodes"
        >
          <Ungroup className="w-3.5 h-3.5 text-amber-500" />
        </button>
      )}

      <div className={`w-[1px] h-4 ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />

      {/* 4. Delete - Batch deletes all target nodes */}
      <button
        type="button"
        onClick={() => deleteNodes(targetIds)}
        title={isMulti ? m.nodeBar.deleteMany(targetNodes.length) : m.nodeBar.deleteNode}
        className="p-1.5 rounded-lg cursor-pointer hover:bg-rose-500/15 text-rose-500 transition"
        data-testid="action-delete-nodes"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

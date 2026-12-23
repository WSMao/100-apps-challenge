import type { Annotation, Style } from '../annotation/document';
import { DEFAULT_STRENGTH } from '../annotation/shapes';

export type Tool = 'select' | 'crop' | Annotation['kind'];

const TOOLS: [Tool, string][] = [
  ['select', '選取'],
  ['arrow', '箭頭'],
  ['line', '直線'],
  ['rectangle', '矩形'],
  ['pen', '畫筆'],
  ['highlighter', '螢光筆'],
  ['text', '文字'],
  ['marker', '編號'],
  ['mosaic', '馬賽克'],
  ['blur', '模糊'],
  ['crop', '裁切'],
];

export const COLORS = [
  ['紅色', '#e5484d'],
  ['黃色', '#ffc53d'],
  ['綠色', '#30a46c'],
  ['藍色', '#0090ff'],
  ['黑色', '#000000'],
  ['白色', '#ffffff'],
] as const;

/** Stroke widths in image pixels. */
export const WIDTHS = [2, 4, 6, 12, 24];

/** Font sizes in image pixels, for text and numbered markers. */
export const FONT_SIZES = [16, 24, 32, 48, 72, 96];

/** Block sizes in image pixels, for mosaic and blur. */
export const STRENGTHS = [8, DEFAULT_STRENGTH, 32, 64];

interface Props {
  tool: Tool;
  onTool(tool: Tool): void;
  style: Style;
  onStyle(change: Partial<Style>): void;
  /** `null` where the action has nothing to act on. */
  onDelete: (() => void) | null;
  onUndo: (() => void) | null;
  onRedo: (() => void) | null;
}

export function Toolbar({ tool, onTool, style, onStyle, onDelete, onUndo, onRedo }: Props) {
  const actions = [
    ['刪除', onDelete],
    ['復原', onUndo],
    ['重做', onRedo],
  ] as const;

  return (
    <div className="toolbar" role="toolbar" aria-label="標註工具">
      {TOOLS.map(([value, label]) => (
        <button key={value} aria-pressed={tool === value} onClick={() => onTool(value)}>
          {label}
        </button>
      ))}
      {COLORS.map(([name, color]) => (
        <button
          key={color}
          className="swatch"
          aria-label={name}
          aria-pressed={style.color === color}
          style={{ background: color }}
          onClick={() => onStyle({ color })}
        />
      ))}
      <NumberSelect
        label="粗細"
        options={WIDTHS}
        value={style.width}
        onChange={(width) => onStyle({ width })}
      />
      <NumberSelect
        label="字級"
        options={FONT_SIZES}
        value={style.fontSize}
        onChange={(fontSize) => onStyle({ fontSize })}
      />
      <NumberSelect
        label="強度"
        options={STRENGTHS}
        value={style.strength ?? DEFAULT_STRENGTH}
        onChange={(strength) => onStyle({ strength })}
      />
      {actions.map(([label, action]) => (
        <button key={label} disabled={!action} onClick={() => action?.()}>
          {label}
        </button>
      ))}
    </div>
  );
}

interface NumberSelectProps {
  label: string;
  options: readonly number[];
  value: number;
  onChange(value: number): void;
}

function NumberSelect({ label, options, value, onChange }: NumberSelectProps) {
  // Resizing by a corner can give a value between the offered ones.
  const all = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {all.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

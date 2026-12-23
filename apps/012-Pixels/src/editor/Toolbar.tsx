import type { Annotation, Style } from '../annotation/document';

export type Tool = 'select' | Annotation['kind'];

const TOOLS: [Tool, string][] = [
  ['select', '選取'],
  ['arrow', '箭頭'],
  ['line', '直線'],
  ['rectangle', '矩形'],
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
      <label>
        粗細
        <select value={style.width} onChange={(e) => onStyle({ width: Number(e.target.value) })}>
          {WIDTHS.map((width) => (
            <option key={width} value={width}>
              {width}
            </option>
          ))}
        </select>
      </label>
      {actions.map(([label, action]) => (
        <button key={label} disabled={!action} onClick={() => action?.()}>
          {label}
        </button>
      ))}
    </div>
  );
}

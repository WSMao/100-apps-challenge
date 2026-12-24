import type { Annotation, Style } from '../annotation/document';
import { DEFAULT_STRENGTH } from '../annotation/shapes';
import { useT, type Key } from '../i18n';
import { Icon } from '../ui/icons';

// Layered images come from pasting and dropping, not from a tool.
export type Tool = 'select' | 'crop' | Exclude<Annotation['kind'], 'image'>;

const TOOLS: Tool[] = [
  'select',
  'arrow',
  'line',
  'rectangle',
  'pen',
  'highlighter',
  'text',
  'marker',
  'mosaic',
  'blur',
  'crop',
];

/** The letter that takes up each tool. */
export const TOOL_KEYS: Record<Tool, string> = {
  select: 'v',
  arrow: 'a',
  line: 'l',
  rectangle: 'r',
  pen: 'p',
  highlighter: 'h',
  text: 't',
  marker: 'n',
  mosaic: 'm',
  blur: 'b',
  crop: 'c',
};

export const COLORS = [
  ['color.red', '#e5484d'],
  ['color.yellow', '#ffc53d'],
  ['color.green', '#30a46c'],
  ['color.blue', '#0090ff'],
  ['color.black', '#000000'],
  ['color.white', '#ffffff'],
] as const satisfies readonly (readonly [Key, string])[];

/** Stroke widths in image pixels. */
export const WIDTHS = [2, 4, 6, 12, 24];

/** Font sizes in image pixels, for text and numbered markers. */
export const FONT_SIZES = [16, 24, 32, 48, 72, 96];

/** Block sizes in image pixels, for mosaic and blur. */
export const STRENGTHS = [8, DEFAULT_STRENGTH, 32, 64];

interface Props {
  /** The tools offered; all of them unless said otherwise. */
  tools?: readonly Tool[];
  tool: Tool;
  onTool(tool: Tool): void;
  style: Style;
  onStyle(change: Partial<Style>): void;
  /** `null` where the action has nothing to act on. */
  onDelete: (() => void) | null;
  onUndo: (() => void) | null;
  onRedo: (() => void) | null;
}

export function Toolbar({ tools = TOOLS, tool, onTool, style, onStyle, onDelete, onUndo, onRedo }: Props) {
  const t = useT();
  const actions = [
    ['edit.delete', onDelete],
    ['edit.undo', onUndo],
    ['edit.redo', onRedo],
  ] as const;

  return (
    <div className="toolbar" role="toolbar" aria-label={t('toolbar.annotate')}>
      {tools.map((value) => (
        <button
          key={value}
          className="icon-button"
          aria-label={t(`tool.${value}`)}
          title={`${t(`tool.${value}`)} (${TOOL_KEYS[value].toUpperCase()})`}
          aria-pressed={tool === value}
          onClick={() => onTool(value)}
        >
          <Icon name={value} />
        </button>
      ))}
      <span className="divider" />
      {COLORS.map(([name, color]) => (
        <button
          key={color}
          className="swatch"
          aria-label={t(name)}
          aria-pressed={style.color === color}
          style={{ background: color }}
          onClick={() => onStyle({ color })}
        />
      ))}
      <span className="divider" />
      <NumberSelect
        label={t('style.width')}
        options={WIDTHS}
        value={style.width}
        onChange={(width) => onStyle({ width })}
      />
      <NumberSelect
        label={t('style.fontSize')}
        options={FONT_SIZES}
        value={style.fontSize}
        onChange={(fontSize) => onStyle({ fontSize })}
      />
      {tools.includes('mosaic') && (
        <NumberSelect
          label={t('style.strength')}
          options={STRENGTHS}
          value={style.strength ?? DEFAULT_STRENGTH}
          onChange={(strength) => onStyle({ strength })}
        />
      )}
      <span className="divider" />
      {actions.map(([key, action]) => (
        <button
          key={key}
          className="icon-button"
          aria-label={t(key)}
          title={t(key)}
          disabled={!action}
          onClick={() => action?.()}
        >
          <Icon name={key === 'edit.delete' ? 'delete' : key === 'edit.undo' ? 'undo' : 'redo'} />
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

import { useEffect, useRef, useState } from 'react';
import type { Annotation, Style } from '../annotation/document';
import { ALIGNMENTS, fewestFor, type Alignment } from '../annotation/align';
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

/** Every kind of annotation, in the order the select filter lists them. */
export const ALL_KINDS: readonly Annotation['kind'][] = [
  'arrow',
  'line',
  'rectangle',
  'pen',
  'highlighter',
  'text',
  'marker',
  'mosaic',
  'blur',
  'image',
];

const MAC = typeof navigator !== 'undefined' && /Mac/.test(navigator.userAgent);

/** The keys shown in the tooltips of undo and redo. */
const ACTION_KEYS = {
  'edit.undo': MAC ? '⌘Z' : 'Ctrl+Z',
  'edit.redo': MAC ? '⇧⌘Z' : 'Ctrl+Y',
} as const;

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
export const FONT_SIZES = [8, 10, 12, 14, 16, 20, 24, 32, 48, 72, 96];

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
  onUndo: (() => void) | null;
  onRedo: (() => void) | null;
  /** The kinds the select tool picks up; the filter is left out without these. */
  selectable?: readonly Annotation['kind'][];
  onSelectable?(kinds: readonly Annotation['kind'][]): void;
  /** How many annotations are selected: two or more bring up the ways to align them. */
  selected?: number;
  onAlign?(how: Alignment): void;
}

export function Toolbar({
  tools = TOOLS,
  tool,
  onTool,
  style,
  onStyle,
  onUndo,
  onRedo,
  selectable,
  onSelectable,
  selected = 0,
  onAlign,
}: Props) {
  const t = useT();
  // Delete is the Delete key: a button for it only took room.
  const actions = [
    ['edit.undo', onUndo],
    ['edit.redo', onRedo],
  ] as const;

  return (
    <div className="toolbar" role="toolbar" aria-label={t('toolbar.annotate')}>
      {actions.map(([key, action]) => (
        <button
          key={key}
          className="icon-button"
          aria-label={t(key)}
          title={`${t(key)} (${ACTION_KEYS[key]})`}
          disabled={!action}
          onClick={() => action?.()}
        >
          <Icon name={key === 'edit.undo' ? 'undo' : 'redo'} />
        </button>
      ))}
      <span className="divider" />
      {tools.map((value) => {
        const button = (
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
        );
        if (value !== 'select' || !selectable || !onSelectable) return button;
        // The filter's arrow sits in the tool's own corner, one control to the eye.
        return (
          <span key={value} className="tool-with-menu">
            {button}
            <SelectFilter kinds={selectable} onChange={onSelectable} />
          </span>
        );
      })}
      {onAlign && selected >= 2 && (
        <span className="align-group" role="group" aria-label={t('align.title')}>
          <span className="divider" />
          {ALIGNMENTS.map((how) => (
            <button
              key={how}
              className="icon-button"
              aria-label={t(`align.${how}`)}
              title={t(`align.${how}`)}
              disabled={selected < fewestFor(how)}
              onClick={() => onAlign(how)}
            >
              <Icon name={`align.${how}`} />
            </button>
          ))}
        </span>
      )}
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

interface SelectFilterProps {
  kinds: readonly Annotation['kind'][];
  onChange(kinds: readonly Annotation['kind'][]): void;
}

/** The kinds the select tool may pick up, in a menu under a small arrow by the tool. */
function SelectFilter({ kinds, onChange }: SelectFilterProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);

  // Closes on a press anywhere else, or Esc.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [open]);

  const label = (kind: Annotation['kind']) => t(kind === 'image' ? 'select.image' : `tool.${kind}`);
  const toggle = (kind: Annotation['kind'], on: boolean) =>
    onChange(on ? ALL_KINDS.filter((k) => k === kind || kinds.includes(k)) : kinds.filter((k) => k !== kind));

  return (
    <span className="select-filter" ref={root}>
      <button
        type="button"
        className="filter-toggle"
        aria-label={t('select.filter')}
        title={t('select.filter')}
        aria-expanded={open}
        data-filtered={kinds.length < ALL_KINDS.length}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chevron" />
      </button>
      {open && (
        <div className="filter-menu" role="group" aria-label={t('select.filter')}>
          <p>{t('select.filterTitle')}</p>
          {/* One box for all: ticked is all, clear is none, a dash is some. */}
          <label className="filter-all">
            <input
              type="checkbox"
              checked={kinds.length === ALL_KINDS.length}
              ref={(box) => {
                if (box) box.indeterminate = kinds.length > 0 && kinds.length < ALL_KINDS.length;
              }}
              onChange={() => onChange(kinds.length === ALL_KINDS.length ? [] : ALL_KINDS)}
            />
            {t('select.all')}
          </label>
          {ALL_KINDS.map((kind) => (
            <label key={kind}>
              <input
                type="checkbox"
                checked={kinds.includes(kind)}
                onChange={(event) => toggle(kind, event.target.checked)}
              />
              {label(kind)}
            </label>
          ))}
        </div>
      )}
    </span>
  );
}

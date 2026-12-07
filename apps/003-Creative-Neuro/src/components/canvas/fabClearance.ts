/**
 * Creative-Neuro Canvas Subsystem - Floating Action Bar clearance (issue #96)
 * Path: src/components/canvas/fabClearance.ts
 *
 * One shared placement rule for the Floating Action Bar (FAB) so it never covers an object's own
 * interactive parts (Line rotate handle / endpoints, Image caption). Each object reports how many
 * px it occupies above / below its box (`computeFabClearance`); `resolveFabPlacement` then flips the
 * bar to the freer side and offsets it past whatever remains. Pure functions, no DOM.
 */
import { resolveImageCaptionConfig } from './nodes/nodeStyleUtils.ts';

/** Space (px, in flow coordinates) an object's own handles / caption occupy outside its box. */
export interface FabClearance {
  above: number;
  below: number;
}

export type FabSide = 'above' | 'below';

export interface FabPlacement {
  side: FabSide;
  /** Extra px to push the bar away from the box, past the occupied clearance. */
  offset: number;
}

export interface FabClearanceNode {
  type?: string;
  width?: number;
  height?: number;
  data?: Record<string, any> | undefined;
}

const NONE: FabClearance = { above: 0, below: 0 };

/** Caption: `mb-2` / `mt-2` gap (8) + `py-0.5` (4) + a little slack, plus its text lines. */
const CAPTION_CHROME = 8 + 4 + 4;
const CAPTION_LINE_HEIGHT = 1.5;
const CAPTION_CHAR_WIDTH = 0.6;

function imageClearance(node: FabClearanceNode): FabClearance {
  const cfg = resolveImageCaptionConfig(node.data as any);
  const width = node.width || 200;
  let lines = 1;
  if (cfg.captionOverflow === 'wrap' && cfg.caption) {
    const perLine = Math.max(1, Math.floor((width - 8) / (cfg.fontSize * CAPTION_CHAR_WIDTH)));
    lines = cfg.caption
      .split('\n')
      .reduce((sum, row) => sum + Math.max(1, Math.ceil(row.length / perLine)), 0);
  }
  const height = Math.ceil(lines * cfg.fontSize * CAPTION_LINE_HEIGHT + CAPTION_CHROME);
  return cfg.captionPosition === 'top' ? { above: height, below: 0 } : { above: 0, below: height };
}

/** Rotate handle sits 28px above the line box (14px knob); endpoint knobs are 12px at both ends. */
const ROTATE_HANDLE_OFFSET = 21;
const ROTATE_HANDLE_RADIUS = 7;
const ENDPOINT_RADIUS = 6;

function lineClearance(node: FabClearanceNode): FabClearance {
  const W = node.width || 160;
  const H = node.height || 32;
  const rotation = node.data?.rotation ?? node.data?.style?.rotation ?? 0;
  const rad = (rotation * Math.PI) / 180;
  const sin = Math.sin(rad);
  const cos = Math.cos(rad);
  // Handle centres relative to the box centre, before rotation (x, y) and their knob radius.
  const handles: Array<[number, number, number]> = [
    [-W / 2, 0, ENDPOINT_RADIUS],
    [W / 2, 0, ENDPOINT_RADIUS],
    [0, -(H / 2 + ROTATE_HANDLE_OFFSET), ROTATE_HANDLE_RADIUS],
  ];
  let minY = 0;
  let maxY = 0;
  for (const [x, y, r] of handles) {
    const screenY = x * sin + y * cos;
    minY = Math.min(minY, screenY - r);
    maxY = Math.max(maxY, screenY + r);
  }
  const round = (v: number) => Math.round(Math.max(0, v) * 100) / 100;
  return { above: round(-minY - H / 2), below: round(maxY - H / 2) };
}

/** How far an object's own handles / caption reach beyond its box, per side. */
export function computeFabClearance(node: FabClearanceNode): FabClearance {
  switch (node.type) {
    case 'image':
      return imageClearance(node);
    case 'line':
      return lineClearance(node);
    default:
      return NONE;
  }
}

/**
 * Picks the side the FAB sits on. `forced` pins it (e.g. a Diagram with no viewport room above).
 * Otherwise it stays above unless the top is occupied and the bottom is freer; the offset then
 * clears whatever remains occupied on the chosen side.
 */
export function resolveFabPlacement(clearance: FabClearance, forced?: FabSide): FabPlacement {
  const side: FabSide =
    forced ?? (clearance.above > 0 && clearance.below < clearance.above ? 'below' : 'above');
  return { side, offset: side === 'above' ? clearance.above : clearance.below };
}

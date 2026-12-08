/**
 * Creative-Neuro External Paste (#100)
 * Path: src/utils/externalPaste.ts
 *
 * Turns text / an image that came from OUTSIDE the App (another app, a screenshot, a web page) into the same
 * `NodeClipboardPayload` the App's own copies use, so one paste path (target scope, Frame adoption, MindMap
 * child / Floating, one Undo step) serves both. Pure: no DOM, no storage.
 */

import type { NeuroNode } from '../types/index.ts';
import { NODE_CLIPBOARD_KIND, NODE_CLIPBOARD_VERSION, type NodeClipboardPayload } from './nodeClipboard.ts';

/** Pasted text wraps inside this width; longer text grows taller instead of wider. */
export const EXTERNAL_TEXT_MAX_WIDTH = 320;
/** A pasted image is scaled down proportionally to at most this width (the stored original is untouched). */
export const EXTERNAL_IMAGE_MAX_WIDTH = 400;

const TEXT_MIN_WIDTH = 80;
const CHAR_WIDTH = 8;
const LINE_HEIGHT = 24;
const TEXT_PADDING_X = 24;
const TEXT_PADDING_Y = 16;

const wrap = (nodes: NeuroNode[]): NodeClipboardPayload => ({
  kind: NODE_CLIPBOARD_KIND,
  version: NODE_CLIPBOARD_VERSION,
  origin: 'canvas',
  nodes,
  edges: [],
  copiedAt: Date.now(),
});

/** A Text node for foreign plain text; `null` when it is empty / whitespace. Line breaks are kept. */
export function buildExternalTextClip(rawText: string): NodeClipboardPayload | null {
  const text = rawText.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
  if (text.trim().length === 0) return null;
  // A whole-Page copy (this App's other clipboard marker) is not text to paste into a canvas
  if (text.includes('creative-neuro/page')) return null;
  const lines = text.split('\n');
  const longest = Math.max(...lines.map((l) => l.length));
  const width = Math.min(
    EXTERNAL_TEXT_MAX_WIDTH,
    Math.max(TEXT_MIN_WIDTH, longest * CHAR_WIDTH + TEXT_PADDING_X)
  );
  const perLine = Math.max(1, Math.floor((width - TEXT_PADDING_X) / CHAR_WIDTH));
  const rows = lines.reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / perLine)), 0);
  return wrap([
    {
      id: 'external-text',
      type: 'text',
      position: { x: 0, y: 0 },
      width,
      height: rows * LINE_HEIGHT + TEXT_PADDING_Y,
      zIndex: 1,
      locked: false,
      data: {
        label: text,
        locked: false,
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        borderWidth: 0,
      },
    },
  ]);
}

/** What an imported (already stored) image contributes to its node. */
export interface ExternalImageInfo {
  assetId: string;
  label: string;
  fileName: string;
  naturalWidth: number;
  naturalHeight: number;
}

/** An Image node over a stored asset, scaled proportionally to at most 400px wide. */
export function buildExternalImageClip(info: ExternalImageInfo): NodeClipboardPayload {
  const natW = info.naturalWidth > 0 ? info.naturalWidth : 240;
  const natH = info.naturalHeight > 0 ? info.naturalHeight : 180;
  const scale = Math.min(1, EXTERNAL_IMAGE_MAX_WIDTH / natW);
  return wrap([
    {
      id: 'external-image',
      type: 'image',
      position: { x: 0, y: 0 },
      width: Math.max(1, Math.round(natW * scale)),
      height: Math.max(1, Math.round(natH * scale)),
      zIndex: 1,
      locked: false,
      data: {
        label: info.label,
        assetId: info.assetId,
        fileName: info.fileName,
        naturalWidth: info.naturalWidth,
        naturalHeight: info.naturalHeight,
        objectFit: 'contain',
        locked: false,
      },
    },
  ]);
}

/**
 * #99 follow-up: multi-format clipboard. Public seam: src/utils/nodeClipboard.ts (pure, no DOM).
 * text/plain is human-readable node text, the payload travels in a custom format (or text/html), and the
 * legacy "JSON in text/plain" form from the first #99 release still pastes.
 */
import { describe, it, expect } from 'vitest';
import type { NeuroNode } from '../src/types/index.ts';
import {
  NODE_CLIPBOARD_CUSTOM_MIME,
  buildCanvasClip,
  parseNodeClip,
  parseNodeClipBundle,
  serializeNodeClip,
  serializeNodeClipBundle,
} from '../src/utils/nodeClipboard.ts';

const shape = (id: string, label: string, extra: Partial<NeuroNode> = {}): NeuroNode => ({
  id,
  type: 'shape',
  position: { x: 0, y: 0 },
  width: 100,
  height: 50,
  zIndex: 1,
  data: { label, shapeType: 'rounded' },
  ...extra,
});

const clipOf = (...labels: string[]) =>
  buildCanvasClip(
    labels.map((l, i) => shape(`n${i}`, l)),
    [],
    labels.map((_, i) => `n${i}`)
  )!;

describe('serializeNodeClipBundle', () => {
  it('puts readable node text, one node per line, in text/plain (never JSON)', () => {
    const bundle = serializeNodeClipBundle(clipOf('Alpha', 'Beta'));
    expect(bundle.text).toBe('Alpha\nBeta');
    expect(bundle.text).not.toContain('creative-neuro');
  });

  it('carries the versioned payload in the custom format and in an html data attribute', () => {
    const clip = clipOf('Alpha');
    const bundle = serializeNodeClipBundle(clip);
    expect(NODE_CLIPBOARD_CUSTOM_MIME).toMatch(/^web application\//);
    expect(JSON.parse(bundle.custom!).nodes[0].data.label).toBe('Alpha');
    expect(bundle.html).toContain('data-creative-neuro-nodes=');
    expect(bundle.html).toContain('Alpha');
  });
});

describe('parseNodeClipBundle', () => {
  it('prefers the custom payload over the plain text', () => {
    const bundle = serializeNodeClipBundle(clipOf('Alpha'));
    const parsed = parseNodeClipBundle({ ...bundle, text: 'something else' });
    expect(parsed?.nodes[0].data.label).toBe('Alpha');
  });

  it('falls back to the html data attribute when the custom format is absent', () => {
    const bundle = serializeNodeClipBundle(clipOf('Alpha', "It's <b>&\"quoted\""));
    const parsed = parseNodeClipBundle({ text: bundle.text, html: bundle.html });
    expect(parsed?.nodes.map((n) => n.data.label)).toEqual(['Alpha', "It's <b>&\"quoted\""]);
  });

  it('still reads the legacy JSON plain text of the first #99 release', () => {
    const clip = clipOf('Legacy');
    const parsed = parseNodeClipBundle({ text: serializeNodeClip(clip) });
    expect(parsed?.nodes[0].data.label).toBe('Legacy');
    expect(parseNodeClip(serializeNodeClip(clip))).not.toBeNull();
  });

  it('treats anything else as foreign text', () => {
    expect(parseNodeClipBundle({ text: 'just some words' })).toBeNull();
    expect(parseNodeClipBundle({ text: 'x', custom: '{"kind":"other"}' })).toBeNull();
    expect(parseNodeClipBundle({ text: 'x', html: '<p data-creative-neuro-nodes="not json">x</p>' })).toBeNull();
    expect(parseNodeClipBundle(null)).toBeNull();
  });
});

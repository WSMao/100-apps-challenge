/**
 * Ticket #89 (PR #88 feedback): Diagram Page and Focus show the same view, like MindMap.
 * Entering Focus enlarges the frame; the viewport is scaled so the same world region stays visible
 * (centered, same content), and leaving Focus restores the Page view.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import {
  diagramPageFrameSize,
  enterDiagramFocusView,
  exitDiagramFocusView,
} from '../src/components/diagram/diagramFocusViewport.ts';

const store = () => useProjectStore.getState();
const viewportOf = (id: string) => store().nodes[id].data.diagram!.viewport;

/** World-space rectangle visible through a frame of the given size. */
function visibleWorld(vp: { x: number; y: number; zoom: number }, w: number, h: number) {
  return { left: -vp.x / vp.zoom, top: -vp.y / vp.zoom, right: (w - vp.x) / vp.zoom, bottom: (h - vp.y) / vp.zoom };
}

function seed(opts: { panelOpen?: boolean } = {}) {
  const id = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  store().setDiagramViewport(id, { x: 37, y: -12, zoom: 0.8 });
  if (opts.panelOpen) store().setDiagramMermaidPanelOpen(id, true);
  return id;
}

describe('Diagram Page/Focus share the same view', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('page frame excludes the header and the open Mermaid panel', () => {
    const id = seed({ panelOpen: true });
    const node = store().nodes[id];
    const doc = node.data.diagram!;
    const closed = diagramPageFrameSize({ ...node, width: 600, height: 400 }, { ...doc, mermaidPanelOpen: false });
    const open = diagramPageFrameSize({ ...node, width: 600, height: 400 }, { ...doc, mermaidPanelOpen: true, mermaidPanelWidth: 300 });
    expect(closed).toEqual({ w: 600, h: 366 });
    expect(open).toEqual({ w: 300, h: 366 });
  });

  it('entering Focus keeps the Page view centered and shows at least the same world region', () => {
    const id = seed();
    const page = { w: 520, h: 306 };
    const before = visibleWorld(viewportOf(id), page.w, page.h);
    enterDiagramFocusView([id], page, { w: 1400, h: 800 });
    const vp = viewportOf(id);
    const after = visibleWorld(vp, 1400, 800);
    expect(vp.zoom).toBeGreaterThan(0.8);
    expect((after.left + after.right) / 2).toBeCloseTo((before.left + before.right) / 2, 6);
    expect((after.top + after.bottom) / 2).toBeCloseTo((before.top + before.bottom) / 2, 6);
    // Page region is fully contained, and is filled along the limiting axis.
    expect(after.left).toBeLessThanOrEqual(before.left + 1e-6);
    expect(after.right).toBeGreaterThanOrEqual(before.right - 1e-6);
    expect(after.top).toBeLessThanOrEqual(before.top + 1e-6);
    expect(after.bottom).toBeGreaterThanOrEqual(before.bottom - 1e-6);
  });

  it('leaving Focus restores the exact Page viewport', () => {
    const id = seed();
    const ctx = enterDiagramFocusView([id], { w: 520, h: 306 }, { w: 1400, h: 800 });
    exitDiagramFocusView(ctx);
    const vp = viewportOf(id);
    expect(vp.x).toBeCloseTo(37, 6);
    expect(vp.y).toBeCloseTo(-12, 6);
    expect(vp.zoom).toBeCloseTo(0.8, 6);
  });
});

/**
 * Ticket #89 round 3, item 1: an Image inside a Diagram has the Page's Caption (inline edit, style
 * controls, SVG / PNG export). PRD #56 behavior, same component and same export markup.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import { buildDiagramNodeBarScope } from '../src/components/diagram/diagramBarScopes.ts';
import { resolveCaptionCommit } from '../src/components/canvas/nodes/ImageCaption.tsx';
import { exportCanvasAsSvg } from '../src/utils/exportUtils.ts';

const store = () => useProjectStore.getState();
beforeEach(() => {
  useProjectStore.getState().resetToSeed();
  useProjectStore.temporal.getState().clear();
});

function seed(caption?: string, extra: Record<string, unknown> = {}) {
  const d = store().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
  const img = store().addDiagramInnerNode(d, {
    type: 'image',
    position: { x: 100, y: 100 },
    width: 200,
    height: 120,
    data: { src: 'data:image/png;base64,AAAA', ...(caption !== undefined ? { caption } : {}), ...extra },
  }) as string;
  store().setDiagramMode(d, 'editing');
  store().setActiveDiagramSelection({
    diagramPath: [d],
    nodeIds: [img],
    edgeIds: [],
    editingItemId: null,
    editingInitialValue: null,
  });
  return { d, img };
}

function markup(d: string): string {
  return renderToStaticMarkup(
    React.createElement(
      ReactFlowProvider,
      null,
      React.createElement(DiagramContainerBox, {
        node: store().nodes[d],
        isOuterSelected: false,
        isDark: false,
        onResizeMouseDown: () => {},
      })
    )
  );
}

describe('Image Caption inside a Diagram (#89 item 1)', () => {
  it('inline edit commits only a changed, trimmed caption', () => {
    expect(resolveCaptionCommit('  Figure 1  ', '')).toBe('Figure 1');
    expect(resolveCaptionCommit('Figure 1', 'Figure 1')).toBeNull();
    expect(resolveCaptionCommit('   ', '')).toBeNull();
    expect(resolveCaptionCommit('', 'Old')).toBe('');
  });

  it('renders the caption width-matched with its position / overflow like the Page', () => {
    const { d, img } = seed('Figure 1: Topology', { captionPosition: 'top', captionOverflow: 'truncate' });
    const html = markup(d);
    expect(html).toContain(`data-testid="image-caption-${img}"`);
    expect(html).toContain('data-caption-position="top"');
    expect(html).toContain('data-caption-overflow="truncate"');
    expect(html).toContain('Figure 1: Topology');
    expect(html).toContain('width:200px');
  });

  it('shows the add-caption hint on a selected Image without caption', () => {
    const { d, img } = seed();
    const html = markup(d);
    expect(html).toContain(`data-testid="image-caption-${img}"`);
    expect(html).toContain('Double-click to add caption');
  });

  it('a Reading-mode Diagram shows an existing caption but offers no editing hint', () => {
    const { d } = seed();
    store().setDiagramMode(d, 'reading');
    expect(markup(d)).not.toContain('Double-click to add caption');
  });

  it('the Floating Action Bar of a selected inner Image offers the Caption style controls', () => {
    const { d } = seed('Cap');
    expect(markup(d)).toContain('data-testid="action-image-caption"');
  });

  it('caption style controls update the inner Image document (position, align, overflow)', () => {
    const { d, img } = seed('Cap');
    const doc = () => store().nodes[d].data.diagram!;
    const scope = buildDiagramNodeBarScope([d], doc(), [img], 1);
    scope.updateNodeData(img, { captionPosition: 'top', textAlign: 'right', captionOverflow: 'truncate' });
    const data = doc().nodes.find((n) => n.id === img)!.data;
    expect(data.captionPosition).toBe('top');
    expect(data.textAlign).toBe('right');
    expect(data.captionOverflow).toBe('truncate');
    expect(markup(d)).toContain('data-caption-position="top"');
  });

  it('SVG export of the Page includes the caption of an Image inside a Diagram (PNG rasterizes this SVG)', () => {
    const { img } = seed('Figure 9: Exported', { captionPosition: 'bottom' });
    const svg = exportCanvasAsSvg(undefined, false);
    expect(svg).toContain('data-diagram-export="true"');
    expect(svg).toContain(`data-node-id="${img}"`);
    expect(svg).toContain('Figure 9: Exported');
    expect(svg).toContain('<image href="data:image/png;base64,AAAA"');
  });

  it('SVG export keeps the caption position (top captions sit above the image)', () => {
    const { img } = seed('Above', { captionPosition: 'top' });
    const svg = exportCanvasAsSvg(undefined, false);
    const imageY = Number(new RegExp(`data-node-id="${img}"[^>]*>.*?<image [^>]*y="(-?[\\d.]+)"`).exec(svg)![1]);
    const textY = Number(new RegExp(`data-node-id="${img}"[^>]*>.*?<tspan [^>]*y="(-?[\\d.]+)"`).exec(svg)![1]);
    expect(textY).toBeLessThan(imageY);
  });

  it('hidden (folded) images are not exported', () => {
    const { d, img } = seed('Hidden cap');
    store().updateDiagramInnerNode(d, img, { hidden: true });
    expect(exportCanvasAsSvg(undefined, false)).not.toContain('Hidden cap');
  });
});

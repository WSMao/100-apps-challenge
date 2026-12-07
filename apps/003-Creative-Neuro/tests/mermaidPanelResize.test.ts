import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { createStandaloneDiagramPayload } from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import {
  MERMAID_PANEL_DEFAULT_WIDTH,
  MERMAID_PANEL_MAX_WIDTH,
  MERMAID_PANEL_MIN_WIDTH,
  clampMermaidPanelWidth,
} from '../src/components/diagram/mermaidPanelWidth.ts';

describe('#85 Mermaid panel width (drag left edge)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  it('clamps to a sensible min/max (literal bounds 240..720, default 280)', () => {
    expect(MERMAID_PANEL_MIN_WIDTH).toBe(240);
    expect(MERMAID_PANEL_MAX_WIDTH).toBe(720);
    expect(MERMAID_PANEL_DEFAULT_WIDTH).toBe(280);
    expect(clampMermaidPanelWidth(10)).toBe(240);
    expect(clampMermaidPanelWidth(500)).toBe(500);
    expect(clampMermaidPanelWidth(5000)).toBe(720);
    expect(clampMermaidPanelWidth(Number.NaN)).toBe(280);
  });

  it('store keeps the width per Diagram, clamped, without undo history', () => {
    const d = useProjectStore.getState().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    useProjectStore.temporal.getState().clear();
    useProjectStore.getState().setDiagramMermaidPanelWidth(d, 400);
    expect(useProjectStore.getState().nodes[d].data.diagram!.mermaidPanelWidth).toBe(400);
    useProjectStore.getState().setDiagramMermaidPanelWidth(d, 99999);
    expect(useProjectStore.getState().nodes[d].data.diagram!.mermaidPanelWidth).toBe(720);
    expect(useProjectStore.temporal.getState().pastStates.length).toBe(0);
  });

  it('open panel renders a left-edge resize handle, the stored width, and an editor wheel region', () => {
    const d = useProjectStore.getState().addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
    useProjectStore.getState().setDiagramMermaidPanelOpen(d, true);
    useProjectStore.getState().setDiagramMermaidPanelWidth(d, 420);
    const html = renderToStaticMarkup(
      React.createElement(
        ReactFlowProvider,
        null,
        React.createElement(DiagramContainerBox, {
          node: useProjectStore.getState().nodes[d],
          isOuterSelected: true,
          isDark: false,
        })
      )
    );
    expect(html).toContain('data-testid="diagram-mermaid-resize-handle"');
    expect(html).toContain('width:420px');
    expect(html).toContain('data-wheel-region="true"');
  });
});

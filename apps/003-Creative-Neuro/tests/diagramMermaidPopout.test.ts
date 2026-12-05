import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import {
  createStandaloneDiagramPayload,
  findOutOfScopeDiagramNodes,
  getMermaidTypePreview,
  isToolAllowedInPureMermaidMode,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import { DiagramMermaidControls } from '../src/components/diagram/DiagramMermaidControls.tsx';
import { DiagramDocumentFocusWorkspace } from '../src/components/diagram/DiagramDocumentFocusWorkspace.tsx';
import { Toolbar } from '../src/components/workspace/Toolbar.tsx';
import type { NeuroNode } from '../src/types/index.ts';

describe('Ticket #86: Mermaid Pop-out Menu & Pure Mermaid Mode', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  describe('Slice 1: Mermaid Type, Preview, Scope Check & Pure Mode Direct Enable', () => {
    it('provides syntax previews for Flowchart, Sequence, State, and Class, and checks tool/node scope', () => {
      expect(getMermaidTypePreview('flowchart')).toContain('flowchart');
      expect(getMermaidTypePreview('sequence')).toContain('sequenceDiagram');
      expect(getMermaidTypePreview('state')).toContain('stateDiagram-v2');
      expect(getMermaidTypePreview('class')).toContain('classDiagram');

      expect(isToolAllowedInPureMermaidMode('select', 'flowchart')).toBe(true);
      expect(isToolAllowedInPureMermaidMode('shape', 'flowchart')).toBe(true);
      expect(isToolAllowedInPureMermaidMode('text', 'flowchart')).toBe(true);
      expect(isToolAllowedInPureMermaidMode('connect', 'flowchart')).toBe(true);
      expect(isToolAllowedInPureMermaidMode('frame', 'flowchart')).toBe(true);
      expect(isToolAllowedInPureMermaidMode('image', 'flowchart')).toBe(false);
      expect(isToolAllowedInPureMermaidMode('draw', 'flowchart')).toBe(false);
      expect(isToolAllowedInPureMermaidMode('line', 'flowchart')).toBe(false);
      expect(isToolAllowedInPureMermaidMode('diagram', 'flowchart')).toBe(false);
      expect(isToolAllowedInPureMermaidMode('mindmap', 'flowchart')).toBe(false);

      const sampleNodes: NeuroNode[] = [
        { id: 's1', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'S1' } },
        { id: 't1', type: 'text', position: { x: 0, y: 0 }, data: { label: 'T1' } },
        { id: 'f1', type: 'frame', position: { x: 0, y: 0 }, data: { label: 'F1' } },
        { id: 'img1', type: 'image', position: { x: 0, y: 0 }, data: { label: 'I1' } },
        { id: 'draw1', type: 'freehand', position: { x: 0, y: 0 }, data: { label: 'D1' } },
      ];
      const outOfScope = findOutOfScopeDiagramNodes(sampleNodes, 'flowchart');
      expect(outOfScope.map((n) => n.id)).toEqual(['img1', 'draw1']);
    });

    it('switches mermaidType and enables pureMermaidMode immediately when no out-of-scope objects exist', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
      store.addDiagramInnerNode(diagramId, {
        id: 'shape-a',
        type: 'shape',
        position: { x: 20, y: 20 },
        data: { label: 'Start' },
      });

      store.setDiagramMermaidType(diagramId, 'sequence');
      expect(useProjectStore.getState().nodes[diagramId].data.diagram?.mermaidType).toBe('sequence');

      store.setDiagramMermaidType(diagramId, 'flowchart');
      store.setToolMode('draw');
      const result = store.requestDiagramPureMermaidMode(diagramId, true);

      expect(result).toEqual({
        ok: true,
        requiresConfirmation: false,
        outOfScopeNodeIds: [],
      });
      const updated = useProjectStore.getState();
      expect(updated.nodes[diagramId].data.diagram?.pureMermaidMode).toBe(true);
      expect(updated.pureMermaidPendingWarning).toBeNull();
      expect(updated.toolMode).toBe('select');
    });
  });

  describe('Slice 2: Out-of-Scope Warning, Highlight, Cancel/Confirm & Pop-out Menu UI', () => {
    it('warns and highlights out-of-scope objects on Pure Mermaid Mode request; cancel keeps state, confirm removes them and enables pure mode', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
      const s1 = store.addDiagramInnerNode(diagramId, {
        id: 'in-shape',
        type: 'shape',
        position: { x: 20, y: 20 },
        data: { label: 'API' },
      })!;
      const img1 = store.addDiagramInnerNode(diagramId, {
        id: 'out-img',
        type: 'image',
        position: { x: 200, y: 20 },
        data: { label: 'Diagram Image' },
      })!;
      const line1 = store.addDiagramInnerNode(diagramId, {
        id: 'out-line',
        type: 'line',
        position: { x: 200, y: 120 },
        data: { label: '' },
      })!;
      store.addDiagramInnerEdge(diagramId, {
        id: 'e-out',
        source: s1,
        target: img1,
        type: 'smoothstep',
      });

      const req = store.requestDiagramPureMermaidMode(diagramId, true);
      expect(req.ok).toBe(false);
      expect(req.requiresConfirmation).toBe(true);
      expect(req.outOfScopeNodeIds).toEqual([img1, line1]);
      expect(useProjectStore.getState().nodes[diagramId].data.diagram?.pureMermaidMode).toBe(false);
      expect(useProjectStore.getState().pureMermaidPendingWarning).toEqual({
        diagramPath: [diagramId],
        diagramId,
        outOfScopeNodeIds: [img1, line1],
      });

      // Render DiagramContainerBox -> out-of-scope nodes highlighted, in-scope not highlighted
      const diagramNode = useProjectStore.getState().nodes[diagramId];
      const canvasHtml = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(DiagramContainerBox, {
            node: diagramNode,
            selected: true,
          })
        )
      );
      expect(canvasHtml).toContain(`data-testid="diagram-mermaid-menu-btn-${diagramId}"`);
      expect(canvasHtml).toContain(`data-testid="diagram-inner-node-${img1}" data-out-of-scope-highlight="true"`);
      expect(canvasHtml).toContain(`data-testid="diagram-inner-node-${line1}" data-out-of-scope-highlight="true"`);
      expect(canvasHtml).not.toContain(`data-testid="diagram-inner-node-${s1}" data-out-of-scope-highlight="true"`);

      // Render Pop-out Menu -> shows Mermaid Type select, syntax preview, Pure Mermaid checkbox, and warning + confirm/cancel
      const menuHtml = renderToStaticMarkup(
        React.createElement(DiagramMermaidControls, {
          diagramPath: [diagramId],
          doc: diagramNode.data.diagram!,
          isDark: false,
          variant: 'page',
          initialMenuOpen: true,
        })
      );
      expect(menuHtml).toContain('data-testid="diagram-mermaid-popover"');
      expect(menuHtml).toContain('data-testid="diagram-mermaid-type-select"');
      expect(menuHtml).toContain('Flowchart');
      expect(menuHtml).toContain('Sequence');
      expect(menuHtml).toContain('State');
      expect(menuHtml).toContain('Class');
      expect(menuHtml).toContain('data-testid="diagram-mermaid-type-preview"');
      expect(menuHtml).toContain('data-testid="diagram-pure-mermaid-checkbox"');
      expect(menuHtml).toContain('data-testid="diagram-pure-mermaid-warning"');
      expect(menuHtml).toContain('data-testid="diagram-pure-mermaid-confirm"');
      expect(menuHtml).toContain('data-testid="diagram-pure-mermaid-cancel"');

      // Cancel keeps all nodes and pureMermaidMode=false
      useProjectStore.getState().cancelDiagramPureMermaidMode();
      expect(useProjectStore.getState().pureMermaidPendingWarning).toBeNull();
      expect(useProjectStore.getState().nodes[diagramId].data.diagram?.pureMermaidMode).toBe(false);
      expect(useProjectStore.getState().nodes[diagramId].data.diagram?.nodes.map((n) => n.id)).toEqual([
        s1,
        img1,
        line1,
      ]);

      // Re-request & Confirm removes out-of-scope nodes + connected edges and enables pureMermaidMode
      useProjectStore.getState().requestDiagramPureMermaidMode(diagramId, true);
      useProjectStore.getState().confirmDiagramPureMermaidMode(diagramId);
      const afterConfirm = useProjectStore.getState();
      expect(afterConfirm.pureMermaidPendingWarning).toBeNull();
      expect(afterConfirm.nodes[diagramId].data.diagram?.pureMermaidMode).toBe(true);
      expect(afterConfirm.nodes[diagramId].data.diagram?.nodes.map((n) => n.id)).toEqual([s1]);
      expect(afterConfirm.nodes[diagramId].data.diagram?.edges).toEqual([]);
      // Pure mode blocks adding out-of-scope nodes
      expect(
        afterConfirm.addDiagramInnerNode(diagramId, {
          type: 'image',
          position: { x: 50, y: 50 },
          data: { label: 'Blocked' },
        })
      ).toBeNull();
    });

    it('renders Mermaid Pop-out Menu trigger in Focus Mode workspace header', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
      const diagramNode = useProjectStore.getState().nodes[diagramId];

      const focusHtml = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(DiagramDocumentFocusWorkspace, {
            diagramId,
            node: diagramNode,
            onClose: () => {},
          })
        )
      );

      expect(focusHtml).toContain('data-testid="diagram-focus-mermaid-toggle"');
      expect(focusHtml).toContain('data-testid="focus-diagram-mermaid-menu-btn"');
    });
  });

  describe('Slice 3: Toolbar Tool Restriction in Pure Mermaid Mode', () => {
    it('disables out-of-scope tools in Toolbar when active editing Diagram has pureMermaidMode=true', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
      store.setSelectedNodes([diagramId]);

      // Before enabling pure mode: all tools enabled
      const normalToolbarHtml = renderToStaticMarkup(React.createElement(Toolbar));
      expect(normalToolbarHtml).toContain('data-testid="tool-btn-image"');
      expect(normalToolbarHtml).not.toContain('data-pure-mermaid-disabled="true"');

      // Enable pure mode (flowchart)
      const res = store.requestDiagramPureMermaidMode(diagramId, true);
      expect(res.ok).toBe(true);

      const pureToolbarHtml = renderToStaticMarkup(React.createElement(Toolbar));
      // Allowed tools in flowchart pure mode
      for (const allowed of ['select', 'shape', 'text', 'connect', 'frame']) {
        expect(pureToolbarHtml).toMatch(
          new RegExp(`data-pure-mermaid-disabled="false"[^>]*data-testid="tool-btn-${allowed}"|data-testid="tool-btn-${allowed}"[^>]*data-pure-mermaid-disabled="false"`)
        );
      }
      // Disallowed tools in flowchart pure mode
      for (const disallowed of ['line', 'draw', 'diagram', 'mindmap', 'image']) {
        expect(pureToolbarHtml).toMatch(
          new RegExp(`data-pure-mermaid-disabled="true"[^>]*data-testid="tool-btn-${disallowed}"|data-testid="tool-btn-${disallowed}"[^>]*data-pure-mermaid-disabled="true"`)
        );
      }
    });

    it('does not wipe content when confirming Pure Mermaid Mode for a type without a supported scope (sequence)', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
      const s1 = store.addDiagramInnerNode(diagramId, { id: 'keep-s', type: 'shape', position: { x: 0, y: 0 }, data: { label: 'S' } })!;
      store.setDiagramMermaidType(diagramId, 'sequence');

      const req = useProjectStore.getState().requestDiagramPureMermaidMode(diagramId, true);
      expect(req.requiresConfirmation).toBe(false);
      expect(req.outOfScopeNodeIds).toEqual([]);
      useProjectStore.getState().confirmDiagramPureMermaidMode(diagramId);
      const doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
      expect(doc.nodes.map((n) => n.id)).toContain(s1);
    });
  });
});

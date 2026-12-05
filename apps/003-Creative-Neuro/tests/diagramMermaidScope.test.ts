import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import {
  createStandaloneDiagramPayload,
  parseMermaid,
  reconcileMermaidAST,
  serializeMermaid,
} from '../src/engine/index.ts';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import { FocusDiagramModal } from '../src/components/editor/FocusDiagramModal.tsx';
import type { NeuroEdge, NeuroNode } from '../src/types/index.ts';

describe('Ticket #85: Strict Mermaid Scope, Non-Destructive Reconciliation & Right Mermaid Panel', () => {
  describe('Slice 1: Strict Mermaid Scope Serialization', () => {
    it('serializes Shape, Text (fallback rectangle), Frame (subgraph + direction), and in-scope Connectors while dropping Image, Freehand, Line, and nested Diagram/MindMap', () => {
      const nodes: NeuroNode[] = [
        {
          id: 'frame_1',
          type: 'frame',
          position: { x: 0, y: 0 },
          width: 400,
          height: 300,
          data: { title: 'Backend Cluster', label: 'Backend Cluster', direction: 'LR' },
        },
        {
          id: 'shape_1',
          type: 'shape',
          parentId: 'frame_1',
          position: { x: 20, y: 40 },
          width: 160,
          height: 60,
          data: { label: 'API Gateway', shapeType: 'rounded' },
        },
        {
          id: 'text_1',
          type: 'text',
          parentId: 'frame_1',
          position: { x: 220, y: 40 },
          width: 140,
          height: 40,
          data: { label: 'Auth Note', shapeType: 'diamond' },
        },
        {
          id: 'shape_2',
          type: 'shape',
          position: { x: 480, y: 40 },
          width: 160,
          height: 60,
          data: { label: 'Database', shapeType: 'cylinder' },
        },
        // Out-of-scope objects
        {
          id: 'img_1',
          type: 'image',
          position: { x: 100, y: 360 },
          width: 200,
          height: 150,
          data: { label: 'Architecture Photo' },
        },
        {
          id: 'free_1',
          type: 'freehand',
          position: { x: 340, y: 360 },
          width: 120,
          height: 80,
          data: { label: 'Sketch' },
        },
        {
          id: 'line_1',
          type: 'line',
          position: { x: 500, y: 360 },
          width: 120,
          height: 20,
          data: { label: 'Divider' },
        },
        {
          id: 'nested_diag',
          type: 'diagram',
          position: { x: 640, y: 360 },
          width: 300,
          height: 220,
          data: { title: 'Nested Sub-Diagram', label: 'Nested Sub-Diagram' },
        },
        {
          id: 'nested_mm',
          type: 'mindmap',
          position: { x: 960, y: 360 },
          width: 300,
          height: 220,
          data: { title: 'Nested MindMap', label: 'Nested MindMap' },
        },
      ];

      const edges: NeuroEdge[] = [
        {
          id: 'e_in_scope',
          source: 'shape_1',
          target: 'shape_2',
          type: 'smoothstep',
          data: { label: 'queries', arrowEnd: true },
        },
        {
          id: 'e_text_in_scope',
          source: 'shape_1',
          target: 'text_1',
          type: 'smoothstep',
          data: { arrowEnd: true },
        },
        {
          id: 'e_to_image',
          source: 'shape_2',
          target: 'img_1',
          type: 'smoothstep',
          data: { label: 'illustrates', arrowEnd: true },
        },
        {
          id: 'e_from_nested_diag',
          source: 'nested_diag',
          target: 'shape_2',
          type: 'smoothstep',
          data: { arrowEnd: true },
        },
      ];

      const code = serializeMermaid(nodes, edges, 'TB');

      expect(code).toContain('flowchart TB');
      expect(code).toContain('subgraph frame_1 ["Backend Cluster"]');
      expect(code).toContain('direction LR');
      expect(code).toContain('shape_1("API Gateway")');
      // Text must fallback to rectangle id["label"] even if shapeType was set
      expect(code).toContain('text_1["Auth Note"]');
      expect(code).not.toContain('text_1{"Auth Note"}');
      expect(code).toContain('shape_2[("Database")]');
      expect(code).toContain('shape_1 -->|queries| shape_2');
      expect(code).toContain('shape_1 --> text_1');

      // Out-of-scope objects and edges touching them must be dropped
      expect(code).not.toContain('img_1');
      expect(code).not.toContain('free_1');
      expect(code).not.toContain('line_1');
      expect(code).not.toContain('nested_diag');
      expect(code).not.toContain('nested_mm');
      expect(code).not.toContain('e_to_image');
      expect(code).not.toContain('illustrates');
    });
  });

  describe('Slice 2: Non-Destructive ID Reconciliation', () => {
    it('preserves existing node coordinates, Style, Lock, Text type, and all out-of-scope objects + their edges', () => {
      const existingNodes: NeuroNode[] = [
        {
          id: 'frame_1',
          type: 'frame',
          position: { x: 10, y: 20 },
          width: 420,
          height: 300,
          locked: true,
          data: {
            title: 'Old Group',
            label: 'Old Group',
            locked: true,
            backgroundColor: '#e2e8f0',
          },
        },
        {
          id: 'shape_1',
          type: 'shape',
          parentId: 'frame_1',
          position: { x: 333, y: 444 },
          width: 180,
          height: 70,
          locked: true,
          data: {
            label: 'Old API',
            shapeType: 'rounded',
            locked: true,
            backgroundColor: '#fef3c7',
            borderColor: '#f59e0b',
            fontSize: 18,
          },
        },
        {
          id: 'text_1',
          type: 'text',
          position: { x: 555, y: 222 },
          width: 150,
          height: 44,
          data: {
            label: 'Old Note',
            fontSize: 16,
            color: '#0f172a',
          },
        },
        {
          id: 'img_1',
          type: 'image',
          position: { x: 50, y: 500 },
          width: 240,
          height: 180,
          data: { label: 'Diagram Photo', src: 'data:image/png;base64,abc' },
        },
        {
          id: 'free_1',
          type: 'freehand',
          position: { x: 320, y: 500 },
          width: 160,
          height: 100,
          data: { label: 'Freehand Stroke' },
        },
        {
          id: 'line_1',
          type: 'line',
          position: { x: 500, y: 500 },
          width: 160,
          height: 32,
          data: { label: '' },
        },
        {
          id: 'nested_diag',
          type: 'diagram',
          position: { x: 700, y: 500 },
          width: 420,
          height: 280,
          data: { title: 'Nested Diagram', label: 'Nested Diagram' },
        },
        {
          id: 'nested_mm',
          type: 'mindmap',
          position: { x: 1150, y: 500 },
          width: 420,
          height: 280,
          data: { title: 'Nested MindMap', label: 'Nested MindMap' },
        },
      ];

      const existingEdges: NeuroEdge[] = [
        {
          id: 'e_out_scope',
          source: 'shape_1',
          target: 'img_1',
          type: 'bezier',
          data: { label: 'ref', arrowEnd: true },
        },
      ];

      const nextMermaid = [
        'flowchart TB',
        '  subgraph frame_1 ["New Group"]',
        '    direction LR',
        '    shape_1("New API")',
        '  end',
        '  text_1["Updated Note"]',
        '  shape_new["Worker"]',
        '  shape_1 --> shape_new',
      ].join('\n');

      const ast = parseMermaid(nextMermaid);
      const result = reconcileMermaidAST(ast, existingNodes, false, {
        existingEdges,
      });

      const byId = new Map(result.nodes.map((n) => [n.id, n]));

      // Frame preserved position, lock, style
      expect(byId.get('frame_1')?.position).toEqual({ x: 10, y: 20 });
      expect(byId.get('frame_1')?.locked).toBe(true);
      expect(byId.get('frame_1')?.data.backgroundColor).toBe('#e2e8f0');
      expect(byId.get('frame_1')?.data.title).toBe('New Group');
      expect(byId.get('frame_1')?.data.direction).toBe('LR');

      // Shape preserved position, lock, style, updated label
      expect(byId.get('shape_1')?.position).toEqual({ x: 333, y: 444 });
      expect(byId.get('shape_1')?.locked).toBe(true);
      expect(byId.get('shape_1')?.data.backgroundColor).toBe('#fef3c7');
      expect(byId.get('shape_1')?.data.borderColor).toBe('#f59e0b');
      expect(byId.get('shape_1')?.data.fontSize).toBe(18);
      expect(byId.get('shape_1')?.data.label).toBe('New API');

      // Text node preserved type: 'text', position, style, updated label
      expect(byId.get('text_1')?.type).toBe('text');
      expect(byId.get('text_1')?.position).toEqual({ x: 555, y: 222 });
      expect(byId.get('text_1')?.data.fontSize).toBe(16);
      expect(byId.get('text_1')?.data.label).toBe('Updated Note');

      // New node added
      expect(byId.get('shape_new')?.type).toBe('shape');
      expect(byId.get('shape_new')?.data.label).toBe('Worker');

      // Out-of-scope objects preserved & NOT marked removed
      for (const outId of ['img_1', 'free_1', 'line_1', 'nested_diag', 'nested_mm']) {
        expect(byId.has(outId)).toBe(true);
        expect(result.removedNodeIds).not.toContain(outId);
      }

      // Out-of-scope edge preserved alongside new in-scope edge
      expect(result.edges.some((e) => e.id === 'e_out_scope')).toBe(true);
      expect(
        result.edges.some((e) => e.source === 'shape_1' && e.target === 'shape_new')
      ).toBe(true);
    });
  });

  describe('Slice 3: Store Mermaid Panel State, Sync Actions & Syntax Error Guard', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
      useProjectStore.temporal.getState().clear();
    });

    it('defaults mermaidPanelOpen=false and mermaidSyncEnabled=false, supports toggling, Canvas->Mermaid, Mermaid->Canvas, bi-directional auto-sync, and preserves canvas on syntax error', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));

      // Defaults
      let doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
      expect(doc.mermaidPanelOpen).toBe(false);
      expect(doc.mermaidSyncEnabled).toBe(false);

      // Toggle panel open & closed
      useProjectStore.getState().toggleDiagramMermaidPanel(diagramId);
      expect(useProjectStore.getState().nodes[diagramId].data.diagram!.mermaidPanelOpen).toBe(true);
      useProjectStore.getState().toggleDiagramMermaidPanel(diagramId);
      expect(useProjectStore.getState().nodes[diagramId].data.diagram!.mermaidPanelOpen).toBe(false);

      // Add in-scope Shape, Text, Frame, Connector + out-of-scope Image
      const frameId = useProjectStore.getState().addDiagramInnerNode(diagramId, {
        id: 'f1',
        type: 'frame',
        position: { x: 10, y: 10 },
        data: { title: 'Core', label: 'Core' },
      })!;
      const s1 = useProjectStore.getState().addDiagramInnerNode(diagramId, {
        id: 's1',
        type: 'shape',
        parentId: frameId,
        position: { x: 30, y: 50 },
        data: { label: 'Start', shapeType: 'rounded', backgroundColor: '#dcfce7' },
      })!;
      const t1 = useProjectStore.getState().addDiagramInnerNode(diagramId, {
        id: 't1',
        type: 'text',
        position: { x: 260, y: 50 },
        data: { label: 'Summary Note' },
      })!;
      const imgId = useProjectStore.getState().addDiagramInnerNode(diagramId, {
        id: 'img1',
        type: 'image',
        position: { x: 40, y: 260 },
        data: { label: 'Photo' },
      })!;
      useProjectStore.getState().addDiagramInnerEdge(diagramId, {
        source: s1,
        target: t1,
        data: { label: 'next' },
      });

      // Canvas -> Mermaid (←)
      const serialized = useProjectStore.getState().syncDiagramCanvasToMermaid(diagramId);
      expect(serialized).toContain('subgraph frm_1 ["Core"]');
      expect(serialized).toContain('rnd_1("Start")');
      expect(serialized).toContain('txt_1["Summary Note"]');
      expect(serialized).toContain('rnd_1 -->|next| txt_1');
      expect(serialized).not.toContain('img1');

      // Syntax error must NOT destroy existing canvas nodes or edges
      const invalidResult = useProjectStore
        .getState()
        .syncDiagramMermaidToCanvas(diagramId, 'flowchart TB\n  s1[unclosed');
      expect(invalidResult.ok).toBe(false);
      expect(invalidResult.error).toBeTruthy();

      doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
      expect(doc.nodes.some((n) => n.id === 's1')).toBe(true);
      expect(doc.nodes.some((n) => n.id === 'img1')).toBe(true);

      // Valid Mermaid -> Canvas (→) preserves coords/style of s1 and preserves img1
      const validResult = useProjectStore.getState().syncDiagramMermaidToCanvas(
        diagramId,
        'flowchart LR\n  subgraph frm_1 ["Core"]\n    rnd_1("Start Updated")\n  end\n  txt_1["Summary Note"]\n  s2["Added Node"]\n  rnd_1 --> s2'
      );
      expect(validResult.ok).toBe(true);

      doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
      expect(doc.diagramOrientation).toBe('LR');
      const s1After = doc.nodes.find((n) => n.id === 's1')!;
      expect(s1After.position).toEqual({ x: 30, y: 50 });
      expect(s1After.data.backgroundColor).toBe('#dcfce7');
      expect(s1After.data.label).toBe('Start Updated');
      expect(doc.nodes.some((n) => n.id === imgId)).toBe(true);
      expect(doc.nodes.some((n) => n.id === 's2')).toBe(true);

      // Enable Sync (bi-directional): mutating inner node auto-updates mermaidCode
      useProjectStore.getState().setDiagramMermaidSyncEnabled(diagramId, true);
      useProjectStore.getState().updateDiagramInnerNode(diagramId, 's2', {
        data: { label: 'Worker Node' },
      });
      doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
      expect(doc.mermaidSyncEnabled).toBe(true);
      expect(doc.mermaidCode).toContain('s2["Worker Node"]');
    });
  });

  describe('Slice 4: Right-Side Toggleable Mermaid Panel in Page Direct Editing & Focus Mode', () => {
    beforeEach(() => {
      useProjectStore.getState().resetToSeed();
      useProjectStore.temporal.getState().clear();
    });

    it('renders Mermaid toggle button in DiagramContainerBox and expands right-side panel with Open/Save/Save As/→/←/Sync toolbar when toggled', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
      const node = useProjectStore.getState().nodes[diagramId];

      // Initially closed
      const closedHtml = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(DiagramContainerBox, {
            node,
            isOuterSelected: true,
            isDark: false,
          })
        )
      );
      expect(closedHtml).toContain(`data-testid="diagram-mermaid-toggle-${diagramId}"`);
      expect(closedHtml).not.toContain(`data-testid="diagram-mermaid-panel-${diagramId}"`);

      // Toggle open
      useProjectStore.getState().toggleDiagramMermaidPanel(diagramId);
      const openNode = useProjectStore.getState().nodes[diagramId];
      const openHtml = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(DiagramContainerBox, {
            node: openNode,
            isOuterSelected: true,
            isDark: false,
          })
        )
      );

      expect(openHtml).toContain(`data-testid="diagram-mermaid-panel-${diagramId}"`);
      expect(openHtml).toContain('data-side="right"');
      // Verify panel appears after viewport canvas in DOM (right side)
      const viewportIdx = openHtml.indexOf('data-diagram-viewport="true"');
      const panelIdx = openHtml.indexOf(`data-testid="diagram-mermaid-panel-${diagramId}"`);
      expect(viewportIdx).toBeGreaterThan(-1);
      expect(panelIdx).toBeGreaterThan(viewportIdx);

      // Verify all 6 compact icon toolbar buttons with tooltips
      expect(openHtml).toContain('data-testid="diagram-mermaid-open"');
      expect(openHtml).toContain('data-testid="diagram-mermaid-save"');
      expect(openHtml).toContain('data-testid="diagram-mermaid-save-as"');
      expect(openHtml).toContain('data-testid="diagram-mermaid-to-canvas"');
      expect(openHtml).toContain('data-testid="diagram-canvas-to-mermaid"');
      expect(openHtml).toContain('data-testid="diagram-mermaid-sync-toggle"');
    });

    it('renders right-side Mermaid panel and toggle button in FocusDiagramModal', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 100, y: 100 }));
      useProjectStore.getState().setFocusedDiagramId(diagramId);
      useProjectStore.getState().setDiagramMermaidPanelOpen(diagramId, true);

      const focusHtml = renderToStaticMarkup(
        React.createElement(FocusDiagramModal, null)
      );
      expect(focusHtml).toContain('data-testid="focus-diagram-modal"');
      expect(focusHtml).toContain('data-testid="diagram-focus-mermaid-toggle"');
      expect(focusHtml).toContain('data-side="right"');
      expect(focusHtml).toContain('data-testid="diagram-mermaid-open"');
      expect(focusHtml).toContain('data-testid="diagram-mermaid-sync-toggle"');
    });
  });
});

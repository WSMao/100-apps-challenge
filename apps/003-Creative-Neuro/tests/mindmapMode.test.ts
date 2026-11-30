import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/useProjectStore.ts';
import { handleGlobalKeyDown } from '../src/components/workspace/ShortcutsHandler.tsx';
import { DiagramPipeline, createMindMapDiagramPayload } from '../src/engine/index.ts';
import {
  connectDiagramEdge,
  navigateSubNodesDirectionally,
  nudgeSubNodes,
  resizeSubNodeBounds,
  addMindMapSubNode,
} from '../src/components/editor/FocusDiagramModal.tsx';
import {
  runDiagramNodeAutoLayout,
  resolveDiagramSurfaceStyle,
} from '../src/components/canvas/nodes/DiagramNode.tsx';

describe('Issue #46: MindMap Mode Integration & Page Tab/Enter Coexistence', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
  });

  it('switches to mindmap tool via M shortcut and preserves regular Page Tab/Enter quick-spawn', () => {
    const store = useProjectStore.getState();

    // Press M -> toolMode becomes 'mindmap'
    const handledM = handleGlobalKeyDown({ key: 'm' });
    expect(handledM).toBe(true);
    expect(useProjectStore.getState().toolMode).toBe('mindmap');

    // Regular Page node Tab & Enter quick-spawn still works
    const rootId = store.addNode({
      type: 'shape',
      position: { x: 100, y: 100 },
      data: { label: 'Regular Page Node' },
    });
    store.setSelectedNodes([rootId]);

    const handledTab = handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} });
    expect(handledTab).toBe(true);
    const afterTabId = useProjectStore.getState().selectedNodeIds[0];
    expect(afterTabId).not.toBe(rootId);
    expect(useProjectStore.getState().nodes[afterTabId]?.data.label).toBe('Child Node');

    const handledEnter = handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} });
    expect(handledEnter).toBe(true);
    const afterEnterId = useProjectStore.getState().selectedNodeIds[0];
    expect(afterEnterId).not.toBe(afterTabId);
    expect(useProjectStore.getState().nodes[afterEnterId]?.data.label).toBe('Sibling Node');
  });

  it('creates a MindMap Mode Diagram node payload and compiles via DiagramPipeline', () => {
    const payload = createMindMapDiagramPayload({ x: 300, y: 200 }, false);
    expect(payload.type).toBe('diagram');
    expect(payload.data.diagramKind).toBe('mindmap');
    expect(payload.data.mindMapDirection).toBe('radial');
    expect(payload.data.continuousLayout).toBe(true);
    expect(Array.isArray(payload.data.customData?.subNodes)).toBe(true);

    const compiled = DiagramPipeline.compile({
      mermaidCode: payload.data.mermaidCode!,
      savedSubNodes: payload.data.customData?.subNodes as any,
      savedSubEdges: payload.data.customData?.subEdges as any,
      diagramKind: 'mindmap',
      mindMapDirection: 'radial',
      continuousLayout: true,
    });
    expect(compiled.syntaxError).toBeNull();
    expect(compiled.nodes.length).toBeGreaterThanOrEqual(1);
    expect(compiled.preview.nodes.length).toBeGreaterThanOrEqual(1);
  });

  it('connectDiagramEdge preserves mindmap syntax when isMindMapMode is true and applies MindMap layout when continuousLayout is enabled', () => {
    const rootNode = {
      id: 'root',
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 140,
      height: 56,
      data: { label: 'Central Topic' },
    } as any;
    const floatingNode = {
      id: 'child1',
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 140,
      height: 56,
      data: { label: 'Branch A' },
    } as any;

    const nonContinuousResult = connectDiagramEdge({
      nodes: [rootNode, floatingNode],
      edges: [],
      connection: { source: 'root', target: 'child1', sourceHandle: null, targetHandle: null },
      isMindMapMode: true,
      continuousLayout: false,
      direction: 'TB',
      mindMapDirection: 'right',
      spacingPreset: 'normal',
      edgeRouting: 'bezier',
      lineJump: false,
    });

    expect(nonContinuousResult.edges).toHaveLength(1);
    expect(nonContinuousResult.code.trimStart().startsWith('mindmap')).toBe(true);
    expect(nonContinuousResult.code).not.toContain('flowchart');
    expect(nonContinuousResult.code).toContain('Central Topic');
    expect(nonContinuousResult.code).toContain('Branch A');

    const continuousResult = connectDiagramEdge({
      nodes: [rootNode, floatingNode],
      edges: [],
      connection: { source: 'root', target: 'child1', sourceHandle: null, targetHandle: null },
      isMindMapMode: true,
      continuousLayout: true,
      direction: 'TB',
      mindMapDirection: 'right',
      spacingPreset: 'normal',
      edgeRouting: 'bezier',
      lineJump: false,
    });

    expect(continuousResult.code.trimStart().startsWith('mindmap')).toBe(true);
    expect(continuousResult.code).not.toContain('flowchart');
    // Continuous layout repositions child1 away from (0, 0)
    const movedChild = continuousResult.nodes.find((n) => n.id === 'child1');
    expect(movedChild?.position.x).not.toBe(0);

    const flowchartResult = connectDiagramEdge({
      nodes: [rootNode, floatingNode],
      edges: [],
      connection: { source: 'root', target: 'child1', sourceHandle: null, targetHandle: null },
      isMindMapMode: false,
      continuousLayout: false,
      direction: 'TB',
      mindMapDirection: 'right',
      spacingPreset: 'normal',
      edgeRouting: 'smoothstep',
      lineJump: false,
    });

    expect(flowchartResult.code.trimStart().startsWith('flowchart')).toBe(true);
  });

  it('runDiagramNodeAutoLayout computes updated subNodes/subEdges for both flowchart and mindmap DiagramNode State A', () => {
    const flowchartPatch = runDiagramNodeAutoLayout({
      label: 'Flow',
      mermaidCode: 'flowchart TD\n  A[Start] --> B[End]',
      diagramOrientation: 'LR',
    });
    expect(Array.isArray(flowchartPatch.customData?.subNodes)).toBe(true);
    expect((flowchartPatch.customData?.subNodes as any[]).length).toBe(2);

    const mindmapPatch = runDiagramNodeAutoLayout({
      label: 'MindMap',
      diagramKind: 'mindmap',
      mindMapDirection: 'right',
      mermaidCode: 'mindmap\n  root((Center))\n    Branch1',
    });
    expect(Array.isArray(mindmapPatch.customData?.subNodes)).toBe(true);
    expect((mindmapPatch.customData?.subNodes as any[]).length).toBe(2);
    expect(mindmapPatch.mermaidCode?.trimStart().startsWith('mindmap')).toBe(true);
  });
});

describe('PR #49: MindMap Transparent Surface & Focus Mode Editing Parity', () => {
  it('createMindMapDiagramPayload defaults to transparent background and border', () => {
    const lightPayload = createMindMapDiagramPayload({ x: 0, y: 0 }, false);
    const darkPayload = createMindMapDiagramPayload({ x: 0, y: 0 }, true);
    expect(lightPayload.data.backgroundColor).toBe('transparent');
    expect(lightPayload.data.borderColor).toBe('transparent');
    expect(darkPayload.data.backgroundColor).toBe('transparent');
    expect(darkPayload.data.borderColor).toBe('transparent');
  });

  it('resolveDiagramSurfaceStyle makes default MindMap transparent with adaptive light/dark preview palette, while preserving custom colors', () => {
    const defaultLight = resolveDiagramSurfaceStyle(
      { diagramKind: 'mindmap', backgroundColor: 'transparent', borderColor: 'transparent' },
      true,
      'light'
    );
    expect(defaultLight.isTransparentMindMap).toBe(true);
    expect(defaultLight.hasCustomBg).toBe(false);
    expect(defaultLight.hasCustomBorder).toBe(false);
    expect(defaultLight.previewTextColor).toBe('#0f172a');
    expect(defaultLight.previewNodeFill).toBe('#ffffff');

    const defaultDark = resolveDiagramSurfaceStyle(
      { diagramKind: 'mindmap' },
      true,
      'dark'
    );
    expect(defaultDark.isTransparentMindMap).toBe(true);
    expect(defaultDark.previewTextColor).toBe('#e2e8f0');
    expect(defaultDark.previewNodeFill).toBe('#1e293b');

    const customMindMap = resolveDiagramSurfaceStyle(
      { diagramKind: 'mindmap', backgroundColor: '#1e293b', borderColor: '#10b981' },
      true,
      'light'
    );
    expect(customMindMap.isTransparentMindMap).toBe(false);
    expect(customMindMap.hasCustomBg).toBe(true);
    expect(customMindMap.hasCustomBorder).toBe(true);
    expect(customMindMap.backgroundColor).toBe('#1e293b');
    expect(customMindMap.borderColor).toBe('#10b981');

    const flowchart = resolveDiagramSurfaceStyle(
      { diagramKind: 'flowchart' },
      false,
      'dark'
    );
    expect(flowchart.isTransparentMindMap).toBe(false);
  });

  it('resizeSubNodeBounds updates width, height, position, and measured bounds on the target sub-node', () => {
    const nodes = [
      { id: 'n1', type: 'shape', position: { x: 100, y: 100 }, width: 140, height: 48, data: { label: 'Root' } },
      { id: 'n2', type: 'shape', position: { x: 300, y: 100 }, width: 140, height: 48, data: { label: 'Child' } },
    ] as any[];

    const resized = resizeSubNodeBounds(nodes, 'n2', { x: 290, y: 95, width: 220, height: 84 });
    expect(resized[0]).toEqual(nodes[0]);
    expect(resized[1].width).toBe(220);
    expect(resized[1].height).toBe(84);
    expect(resized[1].position).toEqual({ x: 290, y: 95 });
    expect(resized[1].measured).toEqual({ width: 220, height: 84 });
  });

  it('addMindMapSubNode supports Tab (child) and Enter (sibling) creation in MindMap Focus Mode', () => {
    const root = {
      id: 'root',
      type: 'shape',
      position: { x: 0, y: 0 },
      width: 140,
      height: 48,
      selected: true,
      data: { label: 'Central Topic', shapeType: 'rounded' },
    } as any;

    const childRes = addMindMapSubNode({
      nodes: [root],
      edges: [],
      kind: 'child',
      continuousLayout: false,
      mindMapDirection: 'right',
      spacingPreset: 'normal',
      edgeRouting: 'bezier',
    });
    expect(childRes.nodes).toHaveLength(2);
    expect(childRes.edges).toHaveLength(1);
    expect(childRes.edges[0].source).toBe('root');
    const createdChild = childRes.nodes.find((n) => n.id !== 'root');
    expect(createdChild?.selected).toBe(true);
    expect(createdChild?.data.label).toBe('New Topic');
    expect(childRes.code).toContain('Central Topic');
    expect(childRes.code).toContain('New Topic');

    const siblingRes = addMindMapSubNode({
      nodes: childRes.nodes,
      edges: childRes.edges,
      kind: 'sibling',
      continuousLayout: false,
      mindMapDirection: 'right',
      spacingPreset: 'normal',
      edgeRouting: 'bezier',
    });
    expect(siblingRes.nodes).toHaveLength(3);
    expect(siblingRes.edges).toHaveLength(2);
    // Sibling of child should share parent 'root'
    expect(siblingRes.edges[1].source).toBe('root');
    const createdSibling = siblingRes.nodes.find((n) => n.data.label === 'Sibling Topic');
    expect(createdSibling?.selected).toBe(true);
  });

  it('navigateSubNodesDirectionally moves selection to closest sub-node in Arrow direction', () => {
    const nodes = [
      { id: 'center', type: 'shape', position: { x: 200, y: 200 }, width: 140, height: 48, selected: true, data: { label: 'Center' } },
      { id: 'right', type: 'shape', position: { x: 420, y: 200 }, width: 140, height: 48, selected: false, data: { label: 'Right' } },
      { id: 'down', type: 'shape', position: { x: 200, y: 340 }, width: 140, height: 48, selected: false, data: { label: 'Down' } },
      { id: 'left', type: 'shape', position: { x: 0, y: 200 }, width: 140, height: 48, selected: false, data: { label: 'Left' } },
    ] as any[];

    const rightNav = navigateSubNodesDirectionally(nodes, 'ArrowRight');
    expect(rightNav.selectedId).toBe('right');
    expect(rightNav.nodes.find((n) => n.id === 'right')?.selected).toBe(true);
    expect(rightNav.nodes.find((n) => n.id === 'center')?.selected).toBe(false);

    const downNav = navigateSubNodesDirectionally(nodes, 'ArrowDown');
    expect(downNav.selectedId).toBe('down');

    const leftNav = navigateSubNodesDirectionally(nodes, 'ArrowLeft');
    expect(leftNav.selectedId).toBe('left');

    const upNav = navigateSubNodesDirectionally(nodes, 'ArrowUp');
    expect(upNav.selectedId).toBeNull();
  });

  it('nudgeSubNodes moves unlocked selected sub-nodes by 1px or 10px with Shift and skips locked sub-nodes', () => {
    const nodes = [
      { id: 'u1', type: 'shape', position: { x: 100, y: 100 }, width: 140, height: 48, selected: true, locked: false, data: { label: 'Unlocked', locked: false } },
      { id: 'l1', type: 'shape', position: { x: 300, y: 100 }, width: 140, height: 48, selected: true, locked: true, data: { label: 'Locked', locked: true } },
    ] as any[];

    const nudge1 = nudgeSubNodes(nodes, 'ArrowRight', false);
    expect(nudge1.moved).toBe(true);
    expect(nudge1.nodes[0].position).toEqual({ x: 101, y: 100 });
    expect(nudge1.nodes[1].position).toEqual({ x: 300, y: 100 });

    const nudge10 = nudgeSubNodes(nudge1.nodes, 'ArrowDown', true);
    expect(nudge10.moved).toBe(true);
    expect(nudge10.nodes[0].position).toEqual({ x: 101, y: 110 });
    expect(nudge10.nodes[1].position).toEqual({ x: 300, y: 100 });
  });
});

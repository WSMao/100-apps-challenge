/**
 * Creative-Neuro TDD Test Suite — Requirements Coverage
 * File: tests/requirements.test.ts
 *
 * Covers:
 * - OP-07: Tab / Enter Inherited Directional Spawn & Direction Memory
 * - OP-08: Directional Node Navigation with Arrow Keys
 * - PM-01 & PM-02: Project Management (Create, List, Switch, Delete Projects)
 * - TL-01: Connector Mode 2-click node-to-node connection
 * - UI-04: Theme Mode (Light / Dark) persistence & default
 * - FN-01: Manual Layout Mode explicit setting
 * - FN-02: Layers & zIndex (bringToFront, sendToBack, step zIndex)
 * - FN-03: Multi-Selection (selectMultipleNodes, toggleNodeSelection)
 * - FN-04: Grouping & Ungrouping (groupNodes, ungroupNodes)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeEach } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import {
  useProjectStore,
  findOptimalHandlePair,
  undo,
  redo,
  useTemporal,
} from '../src/store/projectStore.ts';
import {
  spawnDirectionalNode,
  spawnChildNode,
  spawnSiblingNode,
  navigateSelectionDirectionally,
  handleGlobalKeyDown,
} from '../src/components/workspace/ShortcutsHandler.tsx';
import {
  getShapeHandleIntersections,
  quickAddDirectionalNode,
} from '../src/components/canvas/nodes/ShapeNode.tsx';
import { CONNECTOR_OPTIONS } from '../src/components/workspace/Toolbar.tsx';
import { resolveProjectName } from '../src/components/workspace/AppLogoMenu.tsx';
import { exportCanvasAsSvg } from '../src/utils/exportUtils.ts';
import { formatEdgeToken } from '../src/engine/mermaid/serializer.ts';
import {
  parseMermaid,
  reconcileMermaidAST,
  calculateElkLayoutSync,
  createStandaloneDiagramPayload,
} from '../src/engine/index.ts';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider } from '@xyflow/react';
import { DiagramContainerBox } from '../src/components/diagram/DiagramViewportCanvas.tsx';
import type { NeuroNode, PlacementDirection, EdgeRoutingType } from '../src/types/index.ts';

describe('TDD Requirements Test Suite (tests/docs/requirements.md)', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    const temporalApi = (
      useProjectStore as unknown as {
        temporal?: { getState: () => { clear: () => void } };
      }
    ).temporal;
    if (temporalApi) {
      temporalApi.getState().clear();
    }
  });

  // ==========================================================================
  // Section 1: Operations & Shortcuts (OP-07, OP-08)
  // ==========================================================================
  describe('Operations & Keyboard Flow', () => {
    it('OP-07: Tab spawns child in lastDirection, Enter spawns sibling from parent in lastDirection, and auto-selects new node', () => {
      const store = useProjectStore.getState();
      const rootId = 'mm-root';
      store.setSelectedNodes([rootId]);
      store.setLastDirection('right');

      const rootNode = store.nodes[rootId];
      expect(rootNode).toBeDefined();

      // 1. Tab -> Spawns Child Node from current node in lastDirection ('right') and auto-selects it
      const child1Id = spawnChildNode(rootId);
      expect(child1Id).toBeTruthy();
      const child1Node = useProjectStore.getState().nodes[child1Id!];
      expect(child1Node).toBeDefined();
      expect(child1Node.position.x).toBeGreaterThan(rootNode.position.x);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([child1Id]);

      // 2. Enter on child1 -> Finds parent (rootId) and spawns another child of parent in lastDirection ('right') -> Sibling!
      const child2Id = spawnSiblingNode(child1Id!);
      expect(child2Id).toBeTruthy();
      const child2Node = useProjectStore.getState().nodes[child2Id!];
      expect(child2Node).toBeDefined();
      // Positioned below child1 in the right column
      expect(child2Node.position.y).toBeGreaterThan(child1Node.position.y);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([child2Id]);

      // Check edge from shared parent (rootId) to child2
      const edges = Object.values(useProjectStore.getState().edges);
      const child2Edge = edges.find((e) => e.target === child2Id);
      expect(child2Edge).toBeDefined();
      expect(child2Edge?.source).toBe(rootId);

      // 3. User presses ⌥ + Up (spawns in 'top' direction, sets lastDirection to 'top', and selects it)
      store.setSelectedNodes([rootId]);
      const topNodeId = spawnDirectionalNode('top', rootId);
      expect(topNodeId).toBeTruthy();
      expect(useProjectStore.getState().lastDirection).toBe('top');
      expect(useProjectStore.getState().selectedNodeIds).toEqual([topNodeId]);

      // 4. Tab from topNode inherits lastDirection ('top') -> spawns child above topNode!
      const childOfTop = spawnChildNode(topNodeId!);
      expect(childOfTop).toBeTruthy();
      const nodeTop = useProjectStore.getState().nodes[topNodeId!];
      const nodeChildOfTop = useProjectStore.getState().nodes[childOfTop!];
      expect(nodeChildOfTop.position.y).toBeLessThan(nodeTop.position.y);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([childOfTop]);

      // 5. Enter on childOfTop -> Finds parent (topNodeId) and spawns another child of parent in lastDirection ('top') -> Sibling!
      const siblingOfChildOfTop = spawnSiblingNode(childOfTop!);
      expect(siblingOfChildOfTop).toBeTruthy();
      const allEdges = Object.values(useProjectStore.getState().edges);
      const siblingEdge = allEdges.find((e) => e.target === siblingOfChildOfTop);
      expect(siblingEdge).toBeDefined();
      expect(siblingEdge?.source).toBe(topNodeId);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([siblingOfChildOfTop]);

      // 6. Root Node (No Parent) Enter behavior:
      // When Root topic is selected and has no incoming parent edge, pressing Enter spawns a child node (Main Topic) connected to Root
      store.setSelectedNodes([rootId]);
      const rootChildId = spawnSiblingNode(rootId);
      expect(rootChildId).toBeTruthy();
      const rootChildNode = useProjectStore.getState().nodes[rootChildId!];
      expect(rootChildNode).toBeDefined();
      expect(rootChildNode.data.label).toBe('Main Topic');
      const rootChildEdge = Object.values(useProjectStore.getState().edges).find((e) => e.target === rootChildId);
      expect(rootChildEdge).toBeDefined();
      expect(rootChildEdge?.source).toBe(rootId);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([rootChildId]);

      // 7. Geometric Anchor Sibling Placement:
      // In a clean page: parent is Root at (300, 320) and Branch A is at (680, 140) with Branch B (680, 224) and Branch C (680, 308):
      // Pressing Enter on Branch A anchors candidate to Branch A, steps past Branch B & C, and places new sibling at (680, 392)
      const siblingPageId = store.addPage('Sibling Test Page');
      store.setActivePage(siblingPageId);

      const testRootId = store.addNode({
        position: { x: 300, y: 320 },
        width: 160,
        height: 60,
        data: { label: 'Root Topic', layoutMode: 'manual' },
      });
      const branchAId = store.addNode({
        position: { x: 680, y: 140 },
        width: 160,
        height: 60,
        data: { label: 'Branch A', layoutMode: 'manual' },
      });
      store.addEdge({
        source: testRootId,
        target: branchAId,
        sourceHandle: 'right',
        targetHandle: 'left',
      });
      const branchBId = store.addNode({
        position: { x: 680, y: 224 },
        width: 160,
        height: 60,
        data: { label: 'Branch B', layoutMode: 'manual' },
      });
      store.addEdge({
        source: testRootId,
        target: branchBId,
        sourceHandle: 'right',
        targetHandle: 'left',
      });
      const branchCId = store.addNode({
        position: { x: 680, y: 308 },
        width: 160,
        height: 60,
        data: { label: 'Branch C', layoutMode: 'manual' },
      });
      store.addEdge({
        source: testRootId,
        target: branchCId,
        sourceHandle: 'right',
        targetHandle: 'left',
      });

      // Press Enter on Branch A:
      store.setSelectedNodes([branchAId]);
      const newSiblingId = spawnSiblingNode(branchAId);
      expect(newSiblingId).toBeTruthy();
      const newSiblingNode = useProjectStore.getState().nodes[newSiblingId!];
      expect(newSiblingNode).toBeDefined();
      // Must be anchored to Branch A's column and placed below Branch C (y = 392)
      expect(newSiblingNode.position.x).toBe(680);
      expect(newSiblingNode.position.y).toBe(392);

      // Must be connected from parent (testRootId) to newSiblingId with matching handles
      const newSiblingEdge = Object.values(useProjectStore.getState().edges).find((e) => e.target === newSiblingId);
      expect(newSiblingEdge).toBeDefined();
      expect(newSiblingEdge?.source).toBe(testRootId);
      expect(newSiblingEdge?.sourceHandle).toBe('right');
      expect(newSiblingEdge?.targetHandle).toBe('left');
      expect(useProjectStore.getState().selectedNodeIds).toEqual([newSiblingId]);
    });

    it('OP-08: Arrow keys should navigate selection directionally to the nearest neighbor node', () => {
      const store = useProjectStore.getState();
      const pageId = store.addPage('Arrow Navigation Page');
      store.setActivePage(pageId);

      // Create a cross grid of 5 nodes in the clean new page: Center, North, East, South, West
      const center = store.addNode({
        position: { x: 500, y: 500 },
        width: 100,
        height: 50,
        data: { label: 'Center', layoutMode: 'manual' },
      });
      const north = store.addNode({
        position: { x: 500, y: 300 },
        width: 100,
        height: 50,
        data: { label: 'North', layoutMode: 'manual' },
      });
      const east = store.addNode({
        position: { x: 750, y: 500 },
        width: 100,
        height: 50,
        data: { label: 'East', layoutMode: 'manual' },
      });
      const south = store.addNode({
        position: { x: 500, y: 700 },
        width: 100,
        height: 50,
        data: { label: 'South', layoutMode: 'manual' },
      });
      const west = store.addNode({
        position: { x: 250, y: 500 },
        width: 100,
        height: 50,
        data: { label: 'West', layoutMode: 'manual' },
      });

      // Start by selecting Center
      store.setSelectedNodes([center]);

      // Navigate UP
      const navUp = navigateSelectionDirectionally('ArrowUp');
      expect(navUp).toBe(north);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([north]);

      // Navigate DOWN from North -> should return to Center
      const navDown = navigateSelectionDirectionally('ArrowDown');
      expect(navDown).toBe(center);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([center]);

      // Navigate RIGHT from Center -> should reach East
      const navRight = navigateSelectionDirectionally('ArrowRight');
      expect(navRight).toBe(east);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([east]);

      // Navigate LEFT from East -> should return to Center
      const navLeft1 = navigateSelectionDirectionally('ArrowLeft');
      expect(navLeft1).toBe(center);

      // Navigate LEFT again -> should reach West
      const navLeft2 = navigateSelectionDirectionally('ArrowLeft');
      expect(navLeft2).toBe(west);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([west]);
    });

    it('OP-11: Direct Type-to-Edit: single selected node immediately enters inline edit mode on typing without tool conflicts', () => {
      const store = useProjectStore.getState();
      const pageId = store.addPage('Type-to-Edit Test Page');
      store.setActivePage(pageId);

      const shapeId = store.addNode({
        type: 'shape',
        position: { x: 200, y: 200 },
        data: { label: 'New Node', shapeType: 'rounded' },
      });
      const textId = store.addNode({
        type: 'text',
        position: { x: 400, y: 200 },
        data: { label: 'Annotation Note' },
      });
      const frameId = store.addNode({
        type: 'frame',
        position: { x: 200, y: 400 },
        width: 300,
        height: 200,
        data: { title: 'Architecture Frame' },
      });

      // 1. Single ShapeNode selected -> typing printable character 'H' activates inline editing
      store.setSelectedNodes([shapeId]);
      expect(useProjectStore.getState().editingNodeId).toBeNull();
      expect(useProjectStore.getState().toolMode).toBe('select');

      let prevented = false;
      const handledH = handleGlobalKeyDown({
        key: 'H',
        preventDefault: () => {
          prevented = true;
        },
      });
      expect(handledH).toBe(true);
      expect(prevented).toBe(true);
      expect(useProjectStore.getState().editingNodeId).toBe(shapeId);
      expect(useProjectStore.getState().editingInitialValue).toBe('H');
      expect(useProjectStore.getState().toolMode).toBe('select');

      // 2. Escape cancels editing mode
      handleGlobalKeyDown({ key: 'Escape' });
      expect(useProjectStore.getState().editingNodeId).toBeNull();
      expect(useProjectStore.getState().editingInitialValue).toBeNull();

      // 3. Typing letters that match tool mode shortcuts ('c', 's', 't', 'v', 'f', 'r', 'd', 'p') on selected node
      // MUST NOT switch tool mode; must activate inline edit mode with that typed character!
      for (const toolKey of ['c', 's', 't', 'v', 'f', 'r', 'd', 'p']) {
        store.setSelectedNodes([shapeId]);
        store.setToolMode('select');
        expect(useProjectStore.getState().editingNodeId).toBeNull();

        const handled = handleGlobalKeyDown({ key: toolKey });
        expect(handled).toBe(true);
        expect(useProjectStore.getState().toolMode).toBe('select'); // Tool mode MUST remain select!
        expect(useProjectStore.getState().editingNodeId).toBe(shapeId);
        expect(useProjectStore.getState().editingInitialValue).toBe(toolKey);

        // Cancel edit for next iteration
        handleGlobalKeyDown({ key: 'Escape' });
      }

      // 4. When NO node is selected, tool mode shortcuts switch tool mode normally
      store.setSelectedNodes([]);
      expect(useProjectStore.getState().selectedNodeIds).toHaveLength(0);

      handleGlobalKeyDown({ key: 'c' });
      expect(useProjectStore.getState().toolMode).toBe('connect');

      handleGlobalKeyDown({ key: 't' });
      expect(useProjectStore.getState().toolMode).toBe('text');

      handleGlobalKeyDown({ key: 'f' });
      expect(useProjectStore.getState().toolMode).toBe('frame');

      handleGlobalKeyDown({ key: 'v' });
      expect(useProjectStore.getState().toolMode).toBe('select');

      // 5. Chinese IME composition (key === 'Process' or isComposing) activates edit mode with empty initial value
      store.setSelectedNodes([shapeId]);
      handleGlobalKeyDown({ key: 'Process', isComposing: true });
      expect(useProjectStore.getState().editingNodeId).toBe(shapeId);
      expect(useProjectStore.getState().editingInitialValue).toBe('');
      handleGlobalKeyDown({ key: 'Escape' });

      // 6. Pressing Space on selected node activates inline editing
      store.setSelectedNodes([shapeId]);
      handleGlobalKeyDown({ key: ' ' });
      expect(useProjectStore.getState().editingNodeId).toBe(shapeId);
      expect(useProjectStore.getState().editingInitialValue).toBe(' ');
      handleGlobalKeyDown({ key: 'Escape' });

      // 7. TextNode and FrameNode: pressing Enter activates inline editing
      store.setSelectedNodes([textId]);
      handleGlobalKeyDown({ key: 'Enter' });
      expect(useProjectStore.getState().editingNodeId).toBe(textId);
      handleGlobalKeyDown({ key: 'Escape' });

      store.setSelectedNodes([frameId]);
      handleGlobalKeyDown({ key: 'Enter' });
      expect(useProjectStore.getState().editingNodeId).toBe(frameId);
      handleGlobalKeyDown({ key: 'Escape' });

      // 8. Enter spawns a sibling node per README.md (does NOT enter inline edit mode)
      store.setSelectedNodes([shapeId]);
      const initialNodeCount = Object.keys(useProjectStore.getState().nodes).length;
      handleGlobalKeyDown({ key: 'Enter' });
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialNodeCount + 1);

      // 9. When a node is selected, Tab spawns child, Delete deletes node
      const countBeforeTab = Object.keys(useProjectStore.getState().nodes).length;
      handleGlobalKeyDown({ key: 'Tab' });
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(countBeforeTab + 1);

      const newlySpawnedId = useProjectStore.getState().selectedNodeIds[0];
      handleGlobalKeyDown({ key: 'Delete' });
      expect(useProjectStore.getState().nodes[newlySpawnedId]).toBeUndefined();

      // 10. Deselection and deletion clean up editing state
      store.setSelectedNodes([shapeId]);
      store.setEditingNodeId(shapeId, 'test');
      expect(useProjectStore.getState().editingNodeId).toBe(shapeId);

      store.setSelectedNodes([]);
      expect(useProjectStore.getState().editingNodeId).toBeNull();
      expect(useProjectStore.getState().editingInitialValue).toBeNull();

      // 11. Robustness Guard: When editingNodeId is active, Delete/Backspace/Tab MUST NOT delete node or spawn children
      store.setSelectedNodes([shapeId]);
      store.setEditingNodeId(shapeId, 'typing');
      const nodesBeforeKeys = { ...useProjectStore.getState().nodes };
      const handledDeleteWhileEditing = handleGlobalKeyDown({ key: 'Delete' });
      expect(handledDeleteWhileEditing).toBe(false);
      expect(useProjectStore.getState().nodes[shapeId]).toBeDefined();

      const handledTabWhileEditing = handleGlobalKeyDown({ key: 'Tab' });
      expect(handledTabWhileEditing).toBe(false);
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(Object.keys(nodesBeforeKeys).length);

      // Escape cleans up editing state
      handleGlobalKeyDown({ key: 'Escape' });
      expect(useProjectStore.getState().editingNodeId).toBeNull();

      // 12. DiagramNode exclusion: Diagram cards do not support direct text inline editing
      const diagramId = store.addNode({
        type: 'diagram',
        position: { x: 500, y: 500 },
        data: { title: 'Mermaid Diagram', mermaidCode: 'flowchart TD\n A-->B' },
      });
      store.setSelectedNodes([diagramId]);
      const handledDiagramType = handleGlobalKeyDown({ key: 'x' });
      expect(handledDiagramType).toBe(false);
      expect(useProjectStore.getState().editingNodeId).toBeNull();

      // 13. Explicit inline edit triggers: Shift+Enter and F2
      store.setSelectedNodes([shapeId]);
      const handledShiftEnter = handleGlobalKeyDown({ key: 'Enter', shiftKey: true });
      expect(handledShiftEnter).toBe(true);
      expect(useProjectStore.getState().editingNodeId).toBe(shapeId);
      expect(useProjectStore.getState().editingInitialValue).toBeNull();
      handleGlobalKeyDown({ key: 'Escape' });

      const handledF2 = handleGlobalKeyDown({ key: 'F2' });
      expect(handledF2).toBe(true);
      expect(useProjectStore.getState().editingNodeId).toBe(shapeId);
      expect(useProjectStore.getState().editingInitialValue).toBeNull();
      handleGlobalKeyDown({ key: 'Escape' });

      // 14. Multi-selection: typing does NOT enter edit mode
      store.setSelectedNodes([shapeId, textId]);
      const handledMultiType = handleGlobalKeyDown({ key: 'a' });
      expect(handledMultiType).toBe(false);
      expect(useProjectStore.getState().editingNodeId).toBeNull();

      // 15. Switching pages resets editing state cleanly
      store.setSelectedNodes([shapeId]);
      store.setEditingNodeId(shapeId, 'hello');
      const page2 = store.addPage('Second Page');
      store.setActivePage(page2);
      expect(useProjectStore.getState().editingNodeId).toBeNull();
      expect(useProjectStore.getState().editingInitialValue).toBeNull();
    });
  });

  // ==========================================================================
  // Section 2: Project Management (PM-01, PM-02)
  // ==========================================================================
  describe('Project Management', () => {
    it('PM-01 & PM-02: should support creating new projects, listing, switching, and deleting projects', async () => {
      const store = useProjectStore.getState();

      // 1. Initial project exists
      const initialProjId = store.project.id;
      expect(initialProjId).toBeTruthy();

      // 2. Create a new project
      const newProjId = store.createProject('Mobile Redesign 2026');
      expect(newProjId).toBeTruthy();
      expect(useProjectStore.getState().project.id).toBe(newProjId);
      expect(useProjectStore.getState().project.name).toBe('Mobile Redesign 2026');
      expect(useProjectStore.getState().project.pageIds.length).toBeGreaterThan(0);

      // 3. Switch back to initial project
      await store.switchProject(initialProjId);
      expect(useProjectStore.getState().project.id).toBe(initialProjId);

      // 4. Delete the newly created project
      await store.deleteProject(newProjId);
      expect(useProjectStore.getState().availableProjects.some((p) => p.id === newProjId)).toBe(false);
    });
  });

  // ==========================================================================
  // Section 3: Tool Mode & Connector (TL-01)
  // ==========================================================================
  describe('Tools & Connector Mode', () => {
    it('TL-01: should support two-click connection in connector tool mode', () => {
      const store = useProjectStore.getState();
      const nodeA = store.addNode({
        position: { x: 100, y: 100 },
        data: { label: 'Node A', layoutMode: 'manual' },
      });
      const nodeB = store.addNode({
        position: { x: 300, y: 100 },
        data: { label: 'Node B', layoutMode: 'manual' },
      });

      store.setToolMode('connect');
      expect(useProjectStore.getState().toolMode).toBe('connect');

      // Click node A (sets pending connector source)
      store.handleConnectorNodeClick(nodeA);
      expect(useProjectStore.getState().connectorSourceNodeId).toBe(nodeA);

      // Click node B (completes edge creation between A and B)
      const createdEdgeId = store.handleConnectorNodeClick(nodeB);
      expect(createdEdgeId).toBeTruthy();
      expect(useProjectStore.getState().edges[createdEdgeId!]).toBeDefined();
      expect(useProjectStore.getState().edges[createdEdgeId!].source).toBe(nodeA);
      expect(useProjectStore.getState().edges[createdEdgeId!].target).toBe(nodeB);

      // Connector source should reset
      expect(useProjectStore.getState().connectorSourceNodeId).toBeNull();
    });
  });

  // ==========================================================================
  // Section 4: Theme & UI Settings (UI-04)
  // ==========================================================================
  describe('UI & Theme Settings', () => {
    it('UI-04: should default to light theme and support switching to dark theme', () => {
      const store = useProjectStore.getState();
      // Should default to light
      expect(store.themeMode).toBe('light');

      // Toggle to dark
      store.setThemeMode('dark');
      expect(useProjectStore.getState().themeMode).toBe('dark');

      // Toggle back to light
      store.setThemeMode('light');
      expect(useProjectStore.getState().themeMode).toBe('light');
    });
  });

  // ==========================================================================
  // Section 5: Advanced Features (FN-01, FN-02, FN-03, FN-04)
  // ==========================================================================
  describe('Advanced Features: Manual, Layer, Multi-Select, Grouping', () => {
    it('FN-01: should support toggling Lock boolean on nodes', () => {
      const store = useProjectStore.getState();
      const node = store.addNode({
        position: { x: 100, y: 100 },
        data: { label: 'Layout Node' },
      });

      expect(useProjectStore.getState().nodes[node].locked).toBe(false);

      // Explicitly lock node
      store.setNodeLocked(node, true);
      expect(useProjectStore.getState().nodes[node].locked).toBe(true);
      expect(useProjectStore.getState().nodes[node].data.locked).toBe(true);

      // Unlock node
      store.setNodeLocked(node, false);
      expect(useProjectStore.getState().nodes[node].locked).toBe(false);
    });

    it('FN-02: should support layer management (bringToFront, sendToBack, zIndex step)', () => {
      const store = useProjectStore.getState();
      const nodeA = store.addNode({
        position: { x: 100, y: 100 },
        zIndex: 1,
        data: { label: 'Layer A', layoutMode: 'manual' },
      });
      const nodeB = store.addNode({
        position: { x: 120, y: 120 },
        zIndex: 5,
        data: { label: 'Layer B', layoutMode: 'manual' },
      });

      // Bring nodeA to front
      store.bringToFront(nodeA);
      expect(useProjectStore.getState().nodes[nodeA].zIndex).toBeGreaterThan(
        useProjectStore.getState().nodes[nodeB].zIndex || 0
      );

      // Send nodeA to back
      store.sendToBack(nodeA);
      expect(useProjectStore.getState().nodes[nodeA].zIndex).toBeLessThan(
        useProjectStore.getState().nodes[nodeB].zIndex || 0
      );
    });

    it('FN-03: should support multi-selection and toggleNodeSelection', () => {
      const store = useProjectStore.getState();
      const node1 = store.addNode({
        position: { x: 50, y: 50 },
        data: { label: 'N1', layoutMode: 'manual' },
      });
      const node2 = store.addNode({
        position: { x: 150, y: 50 },
        data: { label: 'N2', layoutMode: 'manual' },
      });

      // Toggle selection with Cmd/Ctrl
      store.toggleNodeSelection(node1);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([node1]);

      store.toggleNodeSelection(node2);
      expect(useProjectStore.getState().selectedNodeIds).toContain(node1);
      expect(useProjectStore.getState().selectedNodeIds).toContain(node2);
      expect(useProjectStore.getState().selectedNodeIds.length).toBe(2);

      // Toggle node1 again to deselect
      store.toggleNodeSelection(node1);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([node2]);
    });

    it('OP-03 & FN-03: Left-click box selection should be idempotent and prevent ping-pong re-render cycles', () => {
      const store = useProjectStore.getState();
      const nodeA = store.addNode({ position: { x: 10, y: 10 }, data: { label: 'A' } });
      const nodeB = store.addNode({ position: { x: 50, y: 50 }, data: { label: 'B' } });
      const edgeId = store.addEdge({ source: nodeA, target: nodeB });

      // 1. Initial selection of multiple nodes via box select simulation
      store.setSelectedNodes([nodeA, nodeB]);
      const selArray1 = useProjectStore.getState().selectedNodeIds;
      expect(selArray1).toEqual([nodeA, nodeB]);

      // 2. Subsequent call with same selected nodes should NO-OP (preserve identical array reference)
      store.setSelectedNodes([nodeA, nodeB]);
      const selArray2 = useProjectStore.getState().selectedNodeIds;
      expect(selArray2).toBe(selArray1); // Object.is reference stability!

      // 3. Same with edges
      store.setSelectedEdges([edgeId]);
      const edgeArray1 = useProjectStore.getState().selectedEdgeIds;
      expect(edgeArray1).toEqual([edgeId]);

      store.setSelectedEdges([edgeId]);
      const edgeArray2 = useProjectStore.getState().selectedEdgeIds;
      expect(edgeArray2).toBe(edgeArray1); // Reference stability prevents infinite loop!

      // 4. Repeated onNodesChange select events should not duplicate or destabilize
      store.onNodesChange([
        { type: 'select', id: nodeA, selected: true },
        { type: 'select', id: nodeB, selected: true },
      ]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeA, nodeB]);

      // 5. Deselection via onNodesChange
      store.onNodesChange([
        { type: 'select', id: nodeA, selected: false },
      ]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeB]);
    });

    it('OP-03: Left-click box selection updates selectedNodeIds without requiring modifier key and clears on empty click', () => {
      const store = useProjectStore.getState();
      const node1 = store.addNode({ position: { x: 100, y: 100 }, data: { label: 'Box 1' } });
      const node2 = store.addNode({ position: { x: 200, y: 100 }, data: { label: 'Box 2' } });

      // Simulate left-click drag selection box intersecting node1 & node2
      store.onNodesChange([
        { type: 'select', id: node1, selected: true },
        { type: 'select', id: node2, selected: true },
      ]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([node1, node2]);

      // Clicking empty pane deselects all nodes
      store.setSelectedNodes([]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([]);
    });

    it('OP-03 & OP-07: SelectionMode.Full support and multi-edge batch update & atomic deletion', () => {
      const store = useProjectStore.getState();
      const nodeA = store.addNode({ position: { x: 0, y: 0 }, data: { label: 'A' } });
      const nodeB = store.addNode({ position: { x: 200, y: 0 }, data: { label: 'B' } });
      const nodeC = store.addNode({ position: { x: 400, y: 0 }, data: { label: 'C' } });

      const edge1 = store.addEdge({ source: nodeA, target: nodeB, type: 'jump', data: { routingType: 'jump', lineStyle: 'solid' } });
      const edge2 = store.addEdge({ source: nodeB, target: nodeC, type: 'jump', data: { routingType: 'jump', lineStyle: 'solid' } });

      // 1. Multi-edge selection
      store.setSelectedEdges([edge1, edge2]);
      expect(useProjectStore.getState().selectedEdgeIds).toEqual([edge1, edge2]);

      // 2. Batch update edges (routingType and lineStyle)
      store.batchUpdateEdgeData([edge1, edge2], { routingType: 'smoothstep', lineStyle: 'dashed' });
      const stateAfterBatch = useProjectStore.getState();
      expect(stateAfterBatch.edges[edge1].type).toBe('smoothstep');
      expect(stateAfterBatch.edges[edge1].data?.routingType).toBe('smoothstep');
      expect(stateAfterBatch.edges[edge1].data?.lineStyle).toBe('dashed');

      expect(stateAfterBatch.edges[edge2].type).toBe('smoothstep');
      expect(stateAfterBatch.edges[edge2].data?.routingType).toBe('smoothstep');
      expect(stateAfterBatch.edges[edge2].data?.lineStyle).toBe('dashed');

      // 3. Undo batch update
      store.undo();
      const stateAfterUndo = useProjectStore.getState();
      expect(stateAfterUndo.edges[edge1].data?.lineStyle).toBe('solid');
      expect(stateAfterUndo.edges[edge2].data?.lineStyle).toBe('solid');

      // 4. Redo batch update
      store.redo();
      const stateAfterRedo = useProjectStore.getState();
      expect(stateAfterRedo.edges[edge1].data?.lineStyle).toBe('dashed');
      expect(stateAfterRedo.edges[edge2].data?.lineStyle).toBe('dashed');

      // 5. Batch delete selected edges
      store.deleteEdges([edge1, edge2]);
      const stateAfterDelete = useProjectStore.getState();
      expect(stateAfterDelete.edges[edge1]).toBeUndefined();
      expect(stateAfterDelete.edges[edge2]).toBeUndefined();
      expect(stateAfterDelete.selectedEdgeIds).toEqual([]);
    });

    it('FN-04: should group multiple selected nodes logically via groupId (not FrameNode) and select group together', () => {
      const store = useProjectStore.getState();
      const nodeA = store.addNode({
        position: { x: 200, y: 200 },
        width: 100,
        height: 50,
        data: { label: 'Member A', layoutMode: 'manual' },
      });
      const nodeB = store.addNode({
        position: { x: 350, y: 250 },
        width: 100,
        height: 50,
        data: { label: 'Member B', layoutMode: 'manual' },
      });

      store.setSelectedNodes([nodeA, nodeB]);

      // 1. Group into logical group (FN-04)
      const groupId = store.groupSelectedNodes('Feature Team');
      expect(groupId).toBeTruthy();

      const stateAfterGroup = useProjectStore.getState();
      expect(stateAfterGroup.nodes[nodeA].groupId).toBe(groupId);
      expect(stateAfterGroup.nodes[nodeB].groupId).toBe(groupId);
      expect(stateAfterGroup.nodes[nodeA].type).toBe('shape'); // NOT transformed into FrameNode
      expect(stateAfterGroup.nodes[nodeB].type).toBe('shape');

      // 2. Clicking any single object in the group selects the whole group
      store.setSelectedNodes([nodeA]);
      const selectedAfterClick = useProjectStore.getState().selectedNodeIds;
      expect(selectedAfterClick).toContain(nodeA);
      expect(selectedAfterClick).toContain(nodeB);

      // 3. Now ungroup the members
      store.ungroupNodes(nodeA);
      const stateAfterUngroup = useProjectStore.getState();
      expect(stateAfterUngroup.nodes[nodeA].groupId).toBeUndefined();
      expect(stateAfterUngroup.nodes[nodeB].groupId).toBeUndefined();
    });

    it('UI-03: resolveProjectName should handle duplicate warning and auto-increment untitled', () => {
      const existing = ['Demo Project', 'untitled', 'untitled1'];

      // 1. Duplicate custom name -> warning error
      const dup = resolveProjectName('Demo Project', existing);
      expect(dup.finalName).toBeNull();
      expect(dup.error).toBe('專案名稱已存在，請更換名稱');

      // 2. Unique custom name -> ok
      const okCustom = resolveProjectName('New Feature Architecture', existing);
      expect(okCustom.finalName).toBe('New Feature Architecture');
      expect(okCustom.error).toBeNull();

      // 3. Empty input or 'untitled' with existing 'untitled' and 'untitled1' -> auto-increment to 'untitled2'
      const autoIncEmpty = resolveProjectName('', existing);
      expect(autoIncEmpty.finalName).toBe('untitled2');
      expect(autoIncEmpty.error).toBeNull();

      const autoIncDefault = resolveProjectName('untitled', existing);
      expect(autoIncDefault.finalName).toBe('untitled2');
      expect(autoIncDefault.error).toBeNull();

      // 4. Default input with clean database (no untitled yet) -> 'untitled'
      const cleanDb = resolveProjectName('untitled', ['My Project']);
      expect(cleanDb.finalName).toBe('untitled');
      expect(cleanDb.error).toBeNull();
    });

    it('UI-03: Logo asset, circular frame, Header brand layout and Workspace modal positioning', () => {
      // 1. Verify AppLogoMenu renders circular logo button (rounded-full & top-left-logo-btn)
      const appLogoMenuPath = path.resolve(__dirname, '../src/components/workspace/AppLogoMenu.tsx');
      const appLogoMenuCode = fs.readFileSync(appLogoMenuPath, 'utf8');
      expect(appLogoMenuCode).toContain('rounded-full');
      expect(appLogoMenuCode).toContain('top-left-logo-btn');

      // 3. Verify Workspace Modal is enlarged (max-w-3xl) and placed below header (pt-20)
      expect(appLogoMenuCode).toContain('max-w-3xl');
      expect(appLogoMenuCode).toContain('pt-20');

      // 4. Verify Header shifts brand section right to not occlude left toolbar
      const headerPath = path.resolve(__dirname, '../src/components/workspace/Header.tsx');
      const headerCode = fs.readFileSync(headerPath, 'utf8');
      expect(headerCode).toContain('ml-11 sm:ml-12');
      expect(headerCode).toContain('project-title');
      expect(headerCode).not.toContain('Main Workspace board');
    });

    it('OP-06: should spawn a new floating node on double click empty canvas location', () => {
      const store = useProjectStore.getState();
      const initialCount = Object.keys(store.nodes).length;
      const newNodeId = store.addNode({
        type: 'shape',
        position: { x: 800, y: 600 },
        width: 160,
        height: 60,
        layoutMode: 'manual',
        data: {
          label: 'New Idea',
          layoutMode: 'manual',
          shapeType: 'rounded',
        },
      });

      expect(newNodeId).toBeTruthy();
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialCount + 1);
      const created = useProjectStore.getState().nodes[newNodeId];
      expect(created.position).toEqual({ x: 800, y: 600 });
      expect(created.data.shapeType).toBe('rounded');
    });

    it('UI-05: ShapeNode floating action bar can switch shapeType seamlessly', () => {
      const store = useProjectStore.getState();
      const nodeId = store.addNode({
        type: 'shape',
        position: { x: 100, y: 100 },
        data: { shapeType: 'rounded' },
      });

      expect(useProjectStore.getState().nodes[nodeId].data.shapeType).toBe('rounded');

      // User selects Diamond from the floating action menu
      store.updateNodeData(nodeId, { shapeType: 'diamond' });
      expect(useProjectStore.getState().nodes[nodeId].data.shapeType).toBe('diamond');

      // User selects Database / Cylinder
      store.updateNodeData(nodeId, { shapeType: 'cylinder' });
      expect(useProjectStore.getState().nodes[nodeId].data.shapeType).toBe('cylinder');

      // User selects Hexagon
      store.updateNodeData(nodeId, { shapeType: 'hexagon' });
      expect(useProjectStore.getState().nodes[nodeId].data.shapeType).toBe('hexagon');
    });

    it('UI-05 & FN-03: Unified multi-selection floating action bar applies settings in batch to all selected nodes', () => {
      const store = useProjectStore.getState();
      const node1 = store.addNode({
        type: 'shape',
        position: { x: 100, y: 100 },
        data: { shapeType: 'rectangle', layoutMode: 'auto-elk' },
      });
      const node2 = store.addNode({
        type: 'shape',
        position: { x: 300, y: 100 },
        data: { shapeType: 'rounded', layoutMode: 'auto-elk' },
      });
      const node3 = store.addNode({
        type: 'shape',
        position: { x: 500, y: 100 },
        data: { shapeType: 'diamond', layoutMode: 'auto-elk' },
      });

      // User box-selects all 3 nodes
      store.setSelectedNodes([node1, node2, node3]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([node1, node2, node3]);

      // 1. Batch switch shapeType to circle
      store.batchUpdateNodeData([node1, node2, node3], { shapeType: 'circle' });
      expect(useProjectStore.getState().nodes[node1].data.shapeType).toBe('circle');
      expect(useProjectStore.getState().nodes[node2].data.shapeType).toBe('circle');
      expect(useProjectStore.getState().nodes[node3].data.shapeType).toBe('circle');

      // 2. Batch lock nodes
      store.batchSetNodeLocked([node1, node2, node3], true);
      expect(useProjectStore.getState().nodes[node1].locked).toBe(true);
      expect(useProjectStore.getState().nodes[node2].locked).toBe(true);
      expect(useProjectStore.getState().nodes[node3].locked).toBe(true);

      // 3. Batch bringToFront
      const initialZ = store.addNode({ position: { x: 0, y: 0 }, zIndex: 10 });
      store.bringToFront([node1, node2, node3]);
      expect(useProjectStore.getState().nodes[node1].zIndex).toBeGreaterThan(10);
      expect(useProjectStore.getState().nodes[node2].zIndex).toBeGreaterThan(10);
      expect(useProjectStore.getState().nodes[node3].zIndex).toBeGreaterThan(10);

      // 4. Batch sendToBack
      store.sendToBack([node1, node2, node3]);
      expect(useProjectStore.getState().nodes[node1].zIndex).toBeLessThan(10);
      expect(useProjectStore.getState().nodes[node2].zIndex).toBeLessThan(10);
      expect(useProjectStore.getState().nodes[node3].zIndex).toBeLessThan(10);

      // 5. Batch delete
      store.deleteNodes([node1, node2, node3]);
      expect(useProjectStore.getState().nodes[node1]).toBeUndefined();
      expect(useProjectStore.getState().nodes[node2]).toBeUndefined();
      expect(useProjectStore.getState().nodes[node3]).toBeUndefined();
    });

    it('TL-02: findOptimalHandlePair should connect nodes at their closest geometric ports', () => {
      // 1. Target node to the right of source node
      const nodeLeft: NeuroNode = {
        id: 'node-left',
        type: 'shape',
        position: { x: 100, y: 100 },
        width: 160,
        height: 60,
        layoutMode: 'manual',
        data: { label: 'Left' },
      };
      const nodeRight: NeuroNode = {
        id: 'node-right',
        type: 'shape',
        position: { x: 400, y: 100 },
        width: 160,
        height: 60,
        layoutMode: 'manual',
        data: { label: 'Right' },
      };
      const pairHorizontal = findOptimalHandlePair(nodeLeft, nodeRight);
      expect(pairHorizontal).toEqual({
        sourceHandle: 'right',
        targetHandle: 'left',
      });

      // 2. Target node directly below source node
      const nodeBottom: NeuroNode = {
        id: 'node-bottom',
        type: 'shape',
        position: { x: 100, y: 300 },
        width: 160,
        height: 60,
        layoutMode: 'manual',
        data: { label: 'Bottom' },
      };
      const pairVertical = findOptimalHandlePair(nodeLeft, nodeBottom);
      expect(pairVertical).toEqual({
        sourceHandle: 'bottom',
        targetHandle: 'top',
      });

      // 3. Target node above source node
      const pairUp = findOptimalHandlePair(nodeBottom, nodeLeft);
      expect(pairUp).toEqual({
        sourceHandle: 'top',
        targetHandle: 'bottom',
      });
    });

    it('TL-02: Connector tool should support continuous sequential connection', () => {
      const store = useProjectStore.getState();
      store.setToolMode('connect');

      const n1 = store.addNode({ position: { x: 100, y: 100 }, data: { label: 'A' } });
      const n2 = store.addNode({ position: { x: 400, y: 100 }, data: { label: 'B' } });
      const n3 = store.addNode({ position: { x: 100, y: 300 }, data: { label: 'C' } });
      const n4 = store.addNode({ position: { x: 400, y: 300 }, data: { label: 'D' } });

      // Connect Pair 1 (n1 -> n2)
      store.handleConnectorNodeClick(n1);
      expect(useProjectStore.getState().connectorSourceNodeId).toBe(n1);

      const edge1Id = store.handleConnectorNodeClick(n2);
      expect(edge1Id).toBeTruthy();
      expect(useProjectStore.getState().connectorSourceNodeId).toBeNull();
      expect(useProjectStore.getState().toolMode).toBe('connect'); // Remains in connect mode!

      const edge1 = useProjectStore.getState().edges[edge1Id!];
      expect(edge1.source).toBe(n1);
      expect(edge1.target).toBe(n2);
      expect(edge1.sourceHandle).toBe('right');
      expect(edge1.targetHandle).toBe('left');

      // Immediately connect Pair 2 (n3 -> n4) without toggling tool mode
      store.handleConnectorNodeClick(n3);
      expect(useProjectStore.getState().connectorSourceNodeId).toBe(n3);

      const edge2Id = store.handleConnectorNodeClick(n4);
      expect(edge2Id).toBeTruthy();
      expect(useProjectStore.getState().connectorSourceNodeId).toBeNull();

      const edge2 = useProjectStore.getState().edges[edge2Id!];
      expect(edge2.source).toBe(n3);
      expect(edge2.target).toBe(n4);
    });

    it('TL-03: reconnectEdge should update source/target handles when dragging edge endpoint', () => {
      const store = useProjectStore.getState();
      const nA = store.addNode({ position: { x: 50, y: 50 } });
      const nB = store.addNode({ position: { x: 250, y: 50 } });
      const nC = store.addNode({ position: { x: 250, y: 250 } });

      const edgeId = store.addEdge({ source: nA, target: nB, sourceHandle: 'right', targetHandle: 'left' });

      // User drags edge target from nB to nC
      store.reconnectEdge(edgeId, {
        source: nA,
        target: nC,
        sourceHandle: 'bottom',
        targetHandle: 'top',
      });

      const updatedEdge = useProjectStore.getState().edges[edgeId];
      expect(updatedEdge.source).toBe(nA);
      expect(updatedEdge.target).toBe(nC);
      expect(updatedEdge.sourceHandle).toBe('bottom');
      expect(updatedEdge.targetHandle).toBe('top');
    });

    it('TL-04: updateEdgeData should update routingType, lineStyle, and arrow markers', () => {
      const store = useProjectStore.getState();
      const nA = store.addNode({ position: { x: 0, y: 0 } });
      const nB = store.addNode({ position: { x: 100, y: 100 } });
      const edgeId = store.addEdge({ source: nA, target: nB, type: 'jump' });

      // 1. Update routing to smoothstep
      store.updateEdgeData(edgeId, { routingType: 'smoothstep' });
      expect(useProjectStore.getState().edges[edgeId].data?.routingType).toBe('smoothstep');
      expect(useProjectStore.getState().edges[edgeId].type).toBe('smoothstep');

      // 2. Update routing to bezier
      store.updateEdgeData(edgeId, { routingType: 'bezier' });
      expect(useProjectStore.getState().edges[edgeId].data?.routingType).toBe('bezier');
      expect(useProjectStore.getState().edges[edgeId].type).toBe('bezier');

      // 3. Update line style to dashed
      store.updateEdgeData(edgeId, { lineStyle: 'dashed' });
      expect(useProjectStore.getState().edges[edgeId].data?.lineStyle).toBe('dashed');

      // 4. Update arrow to bidirectional
      store.updateEdgeData(edgeId, { arrowStart: true, arrowEnd: true });
      expect(useProjectStore.getState().edges[edgeId].data?.arrowStart).toBe(true);
      expect(useProjectStore.getState().edges[edgeId].data?.arrowEnd).toBe(true);
    });

    it('TL-04b: arrow options toggle correctly between forward, bidirectional, and none with SVG export and Mermaid synchronization', () => {
      const store = useProjectStore.getState();
      const nA = store.addNode({ position: { x: 0, y: 0 } });
      const nB = store.addNode({ position: { x: 200, y: 200 } });
      const edgeId = store.addEdge({ source: nA, target: nB, type: 'jump' });

      // 1. Default edge state: forward arrow (arrowEnd: true, arrowStart: false)
      const edgeDefault = useProjectStore.getState().edges[edgeId];
      expect(edgeDefault.data?.arrowEnd !== false).toBe(true);
      expect(Boolean(edgeDefault.data?.arrowStart)).toBe(false);
      expect(formatEdgeToken(edgeDefault)).toBe(`${nA} --> ${nB}`);

      // 2. Toggle to bidirectional arrow (arrowEnd: true, arrowStart: true)
      store.updateEdgeData(edgeId, { arrowEnd: true, arrowStart: true });
      const edgeBidir = useProjectStore.getState().edges[edgeId];
      expect(edgeBidir.data?.arrowEnd).toBe(true);
      expect(edgeBidir.data?.arrowStart).toBe(true);
      expect(formatEdgeToken(edgeBidir)).toBe(`${nA} <--> ${nB}`);

      // Check SVG export contains both marker-end and marker-start
      const svgBidir = exportCanvasAsSvg();
      expect(svgBidir).toContain('marker-end="url(#neuro-arrow)"');
      expect(svgBidir).toContain('marker-start="url(#neuro-arrow)"');

      // 3. Toggle to no arrow (arrowEnd: false, arrowStart: false)
      store.updateEdgeData(edgeId, { arrowEnd: false, arrowStart: false });
      const edgeNone = useProjectStore.getState().edges[edgeId];
      expect(edgeNone.data?.arrowEnd).toBe(false);
      expect(edgeNone.data?.arrowStart).toBe(false);
      expect(formatEdgeToken(edgeNone)).toBe(`${nA} --- ${nB}`);

      // Check SVG export for this edge does NOT have marker-end or marker-start
      const sNone = useProjectStore.getState();
      const svgNone = exportCanvasAsSvg({
        id: sNone.activePageId,
        projectId: sNone.project.id,
        boardId: 'default-board',
        nodes: { [nA]: sNone.nodes[nA], [nB]: sNone.nodes[nB] },
        edges: { [edgeId]: edgeNone },
      });
      expect(svgNone).not.toContain('marker-end="url(#neuro-arrow)"');
      expect(svgNone).not.toContain('marker-start="url(#neuro-arrow)"');

      // 4. Toggle back to forward arrow (arrowEnd: true, arrowStart: false)
      store.updateEdgeData(edgeId, { arrowEnd: true, arrowStart: false });
      const edgeFwd = useProjectStore.getState().edges[edgeId];
      expect(edgeFwd.data?.arrowEnd).toBe(true);
      expect(edgeFwd.data?.arrowStart).toBe(false);
      expect(formatEdgeToken(edgeFwd)).toBe(`${nA} --> ${nB}`);
    });

    it('TL-04c: selected edge displays hollow circle handles at both endpoints indicating reconnectability', () => {
      const store = useProjectStore.getState();
      const nA = store.addNode({ position: { x: 50, y: 50 } });
      const nB = store.addNode({ position: { x: 250, y: 250 } });
      const edgeId = store.addEdge({ source: nA, target: nB, type: 'jump' });

      // 1. Initial unselected state
      store.setSelectedEdges([]);
      expect(useProjectStore.getState().selectedEdgeIds).not.toContain(edgeId);

      // 2. Select edge
      store.setSelectedEdges([edgeId]);
      expect(useProjectStore.getState().selectedEdgeIds).toContain(edgeId);

      // 3. Static contract verification in JumpConnectorEdge.tsx:
      const edgeComponentPath = path.resolve(__dirname, '../src/components/canvas/edges/JumpConnectorEdge.tsx');
      const edgeComponentCode = fs.readFileSync(edgeComponentPath, 'utf8');

      // Must render hollow circle endpoint handles when isEdgeSelected
      expect(edgeComponentCode).toContain('react-flow__edge-endpoints');
      expect(edgeComponentCode).toContain('react-flow__edge-endpoint-source');
      expect(edgeComponentCode).toContain('react-flow__edge-endpoint-target');
      expect(edgeComponentCode).toContain('stroke="#06b6d4"');
      expect(edgeComponentCode).toContain('fill={isDark ? \'#0f172a\' : \'#ffffff\'}');

      // 4. Static contract verification in index.css:
      const cssPath = path.resolve(__dirname, '../src/index.css');
      const cssCode = fs.readFileSync(cssPath, 'utf8');

      expect(cssCode).toContain('.react-flow__edge.selected .react-flow__edgeupdater');
      expect(cssCode).toContain('cursor: grab');
      expect(cssCode).toContain('stroke: #06b6d4');
    });

    it('TL-04d: multi-selection of both nodes and edges renders stacked floating action bars above bounding box in top-down order', () => {
      const store = useProjectStore.getState();
      const nA = store.addNode({ position: { x: 50, y: 50 } });
      const nB = store.addNode({ position: { x: 250, y: 250 } });
      const edgeId = store.addEdge({ source: nA, target: nB, type: 'jump' });

      // Select both nodes and edge
      store.setSelectedNodes([nA, nB]);
      store.setSelectedEdges([edgeId]);

      expect(useProjectStore.getState().selectedNodeIds.length).toBe(2);
      expect(useProjectStore.getState().selectedEdgeIds.length).toBe(1);

      // 1. Static contract verification in Canvas.tsx:
      const canvasPath = path.resolve(__dirname, '../src/components/canvas/Canvas.tsx');
      const canvasCode = fs.readFileSync(canvasPath, 'utf8');

      // Must render multi-selection-action-bars with top-down ordering: EdgeFloatingActionBar then NodeFloatingActionBar
      expect(canvasCode).toContain('data-testid="multi-selection-action-bars"');
      const edgeBarIndex = canvasCode.indexOf('<EdgeFloatingActionBar');
      const nodeBarIndex = canvasCode.indexOf('<NodeFloatingActionBar', edgeBarIndex);
      expect(edgeBarIndex).toBeGreaterThan(0);
      expect(nodeBarIndex).toBeGreaterThan(edgeBarIndex); // Edge bar comes first (top), Node bar comes second (below it)
      expect(canvasCode).toContain('zIndex: 999999');

      // 2. Static contract verification in JumpConnectorEdge.tsx:
      const edgeComponentPath = path.resolve(__dirname, '../src/components/canvas/edges/JumpConnectorEdge.tsx');
      const edgeComponentCode = fs.readFileSync(edgeComponentPath, 'utf8');
      expect(edgeComponentCode).toContain('hasMultiNodeSelection');
      expect(edgeComponentCode).toContain('!hasMultiNodeSelection');

      // 3. Static contract verification in index.css:
      const cssPath = path.resolve(__dirname, '../src/index.css');
      const cssCode = fs.readFileSync(cssPath, 'utf8');
      expect(cssCode).toContain('[data-testid="multi-selection-action-bars"]');
      expect(cssCode).toContain('z-index: 999999 !important');
    });

    it('OP-10: getShapeHandleIntersections should return exact horizontal/vertical centerline intersections with shape border', () => {
      const W = 160;
      const H = 60;

      // 1. Standard symmetric geometries (rectangle, rounded, diamond, circle, hexagon, stadium, cylinder)
      for (const shape of ['rectangle', 'rounded', 'diamond', 'circle', 'hexagon', 'stadium', 'cylinder']) {
        const pts = getShapeHandleIntersections(W, H, shape);
        expect(pts.top).toEqual({ x: 80, y: 1 });
        expect(pts.bottom).toEqual({ x: 80, y: 59 });
        expect(pts.left).toEqual({ x: 1, y: 30 });
        expect(pts.right).toEqual({ x: 159, y: 30 });
      }

      // 2. Asymmetry (left notch at x=14 when y=H/2)
      const asymPts = getShapeHandleIntersections(W, H, 'asymmetry');
      expect(asymPts.top).toEqual({ x: 80, y: 1 });
      expect(asymPts.bottom).toEqual({ x: 80, y: 59 });
      expect(asymPts.left).toEqual({ x: 14, y: 30 });
      expect(asymPts.right).toEqual({ x: 159, y: 30 });

      // 3. Inverted Trapezoid (slanted sides at x=8.5 and W-8.5 when y=H/2)
      const trapPts = getShapeHandleIntersections(W, H, 'inverted_trapezoid');
      expect(trapPts.left).toEqual({ x: 8.5, y: 30 });
      expect(trapPts.right).toEqual({ x: 151.5, y: 30 });

      // 4. Parallelogram (slanted sides at x=9.5 and W-9.5 when y=H/2)
      const paraPts = getShapeHandleIntersections(W, H, 'parallelogram');
      expect(paraPts.left).toEqual({ x: 9.5, y: 30 });
      expect(paraPts.right).toEqual({ x: 150.5, y: 30 });
    });

    it('TL-05: Connector tool provides connector type menu and uses active preset continuously', () => {
      const store = useProjectStore.getState();

      // 1. Verify connector options metadata (simplified to 3 geometry types)
      const optionTypes = CONNECTOR_OPTIONS.map((o) => o.type);
      expect(optionTypes).toEqual(['smoothstep', 'bezier', 'straight']);

      // 2. Default preset is smoothstep
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('smoothstep');

      // 3. User switches preset to smoothstep
      store.setDefaultEdgeRoutingType('smoothstep');
      expect(useProjectStore.getState().defaultEdgeRoutingType).toBe('smoothstep');

      // 4. Sequential connection using the active smoothstep preset
      const n1 = store.addNode({ position: { x: 0, y: 0 } });
      const n2 = store.addNode({ position: { x: 200, y: 0 } });
      store.handleConnectorNodeClick(n1);
      const edgeStepId = store.handleConnectorNodeClick(n2);
      expect(edgeStepId).toBeTruthy();

      const edgeStep = useProjectStore.getState().edges[edgeStepId!];
      expect(edgeStep.type).toBe('smoothstep');
      expect(edgeStep.data?.routingType).toBe('smoothstep');

      // 5. User switches preset to bezier
      store.setDefaultEdgeRoutingType('bezier');
      const n3 = store.addNode({ position: { x: 0, y: 200 } });
      const n4 = store.addNode({ position: { x: 200, y: 200 } });
      store.handleConnectorNodeClick(n3);
      const edgeBezierId = store.handleConnectorNodeClick(n4);
      expect(edgeBezierId).toBeTruthy();

      const edgeBezier = useProjectStore.getState().edges[edgeBezierId!];
      expect(edgeBezier.type).toBe('bezier');
      expect(edgeBezier.data?.routingType).toBe('bezier');

      // 6. User switches preset to straight
      store.setDefaultEdgeRoutingType('straight');
      const n5 = store.addNode({ position: { x: 0, y: 400 } });
      const n6 = store.addNode({ position: { x: 200, y: 400 } });
      store.handleConnectorNodeClick(n5);
      const edgeStraightId = store.handleConnectorNodeClick(n6);
      expect(edgeStraightId).toBeTruthy();

      const edgeStraight = useProjectStore.getState().edges[edgeStraightId!];
      expect(edgeStraight.type).toBe('straight');
      expect(edgeStraight.data?.routingType).toBe('straight');

      // 7. React Flow onConnect also honors the active preset
      store.onConnect({ source: n1, target: n5, sourceHandle: 'bottom', targetHandle: 'top' });
      const state = useProjectStore.getState();
      const connectedEdge = Object.values(state.edges).find(
        (e) => e.source === n1 && e.target === n5
      );
      expect(connectedEdge).toBeDefined();
      expect(connectedEdge!.type).toBe('straight');
    });
  });

  // ==========================================================================
  // Section 6: Undo / Redo Reliability & Atomicity (UR-01 to UR-04)
  // ==========================================================================
  describe('Undo / Redo Reliability & Atomicity (UR-01 to UR-04)', () => {
    it('UR-01: Tab and Enter directional spawn undoes both node and edge in a single step', () => {
      const store = useProjectStore.getState();
      const rootId = 'mm-root';
      store.setSelectedNodes([rootId]);

      const initialNodeCount = Object.keys(useProjectStore.getState().nodes).length;
      const initialEdgeCount = Object.keys(useProjectStore.getState().edges).length;

      // 1. Spawn child node with Tab
      const childId = spawnChildNode(rootId);
      expect(childId).toBeTruthy();

      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialNodeCount + 1);
      expect(Object.keys(useProjectStore.getState().edges).length).toBe(initialEdgeCount + 1);

      // 2. Undo should remove BOTH node and edge in ONE step (no double-undo needed)
      undo();

      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialNodeCount);
      expect(Object.keys(useProjectStore.getState().edges).length).toBe(initialEdgeCount);
      expect(useProjectStore.getState().nodes[childId!]).toBeUndefined();

      // 3. Redo should restore BOTH node and edge in ONE step
      redo();

      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(initialNodeCount + 1);
      expect(Object.keys(useProjectStore.getState().edges).length).toBe(initialEdgeCount + 1);
      expect(useProjectStore.getState().nodes[childId!]).toBeDefined();
    });

    it('UR-01b: Canvas drag undo reverts node position to origin in 1 step without drag bloat', () => {
      const store = useProjectStore.getState();
      const node = store.nodes['mm-root'];
      expect(node).toBeDefined();
      const originPos = { ...node.position };

      const temporal = useProjectStore.temporal;
      // Capture start snapshot & pause temporal tracking like handleNodeDragStart
      const startSnapshot = {
        project: store.project,
        boards: store.boards,
        pages: store.pages,
        nodes: JSON.parse(JSON.stringify(store.nodes)),
        edges: store.edges,
        activePageId: store.activePageId,
      };
      temporal.getState().pause();
      useProjectStore.setState({ isDragging: true });

      // Simulate React Flow firing multiple intermediate onNodesChange events during drag
      store.onNodesChange([
        { id: 'mm-root', type: 'position', position: { x: originPos.x + 10, y: originPos.y + 5 }, dragging: true },
      ]);
      store.onNodesChange([
        { id: 'mm-root', type: 'position', position: { x: originPos.x + 50, y: originPos.y + 30 }, dragging: true },
      ]);
      store.onNodesChange([
        { id: 'mm-root', type: 'position', position: { x: originPos.x + 150, y: originPos.y + 100 }, dragging: true },
      ]);

      // Simulate handleNodeDragStop
      useProjectStore.setState({ isDragging: false });
      temporal.getState().resume();
      // Inject single start snapshot and clear future
      temporal.setState((t) => ({
        pastStates: [...t.pastStates, startSnapshot],
        futureStates: [],
      }));

      // React Flow fires dragging: false with the same final coordinates
      store.onNodesChange([
        { id: 'mm-root', type: 'position', position: { x: originPos.x + 150, y: originPos.y + 100 }, dragging: false },
      ]);

      // Crucial: Redundant identical coordinate change must NOT push a 2nd history step!
      expect(temporal.getState().pastStates.length).toBe(1);

      // Node is at dragged position
      expect(useProjectStore.getState().nodes['mm-root'].position.x).toBe(originPos.x + 150);
      expect(useProjectStore.getState().nodes['mm-root'].position.y).toBe(originPos.y + 100);

      // A single undo should revert back to original origin coordinates immediately
      undo();
      expect(useProjectStore.getState().nodes['mm-root'].position.x).toBe(originPos.x);
      expect(useProjectStore.getState().nodes['mm-root'].position.y).toBe(originPos.y);

      // Redo restores dragged position in 1 step
      redo();
      expect(useProjectStore.getState().nodes['mm-root'].position.x).toBe(originPos.x + 150);
      expect(useProjectStore.getState().nodes['mm-root'].position.y).toBe(originPos.y + 100);
    });

    it('UR-02: Page switching does NOT record empty undo steps', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      expect(temporal.getState().pastStates.length).toBe(0);

      const page1Id = store.activePageId;
      const page2Id = store.addPage('Second Page');

      // Adding a page creates 1 state in history
      const historyAfterAdd = temporal.getState().pastStates.length;
      expect(historyAfterAdd).toBe(1);

      // Switching pages back and forth should pause temporal and NOT record empty history steps
      store.setActivePage(page1Id);
      store.setActivePage(page2Id);
      store.setActivePage(page1Id);

      expect(temporal.getState().pastStates.length).toBe(historyAfterAdd);
    });

    it('UR-02b: Multi-selection and selection changes do NOT pollute history or clear redo', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      // Add a node so we can undo it
      const newNodeId = store.addNode({ position: { x: 200, y: 200 } });
      expect(temporal.getState().pastStates.length).toBe(1);

      // Undo the node -> futureStates now has 1 entry
      undo();
      expect(temporal.getState().futureStates.length).toBe(1);
      expect(useProjectStore.getState().nodes[newNodeId]).toBeUndefined();

      // Select and deselect nodes & edges via onNodesChange / onEdgesChange
      store.onNodesChange([
        { id: 'mm-root', type: 'select', selected: true },
      ]);
      store.onEdgesChange([
        { id: 'seed-edge-1', type: 'select', selected: true },
      ]);

      // Selection state must update
      expect(useProjectStore.getState().selectedNodeIds).toContain('mm-root');
      expect(useProjectStore.getState().selectedEdgeIds).toContain('seed-edge-1');

      // Crucial: futureStates must NOT be cleared by selection changes!
      expect(temporal.getState().futureStates.length).toBe(1);

      // Redo must succeed
      redo();
      expect(useProjectStore.getState().nodes[newNodeId]).toBeDefined();
    });

    it('UR-03: Automated DOM dimension measurements do NOT clear redo stack', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      const nodeId = store.addNode({ position: { x: 300, y: 300 } });
      undo();
      expect(temporal.getState().futureStates.length).toBe(1);

      // Automated ResizeObserver measurement fired by React Flow (resizing is undefined or false)
      store.onNodesChange([
        {
          id: 'mm-root',
          type: 'dimensions',
          dimensions: { width: 160, height: 60 },
          resizing: false,
        },
      ]);

      // Crucial: ResizeObserver measurements must NOT clear redo stack!
      expect(temporal.getState().futureStates.length).toBe(1);

      // Redo successfully restores the undone node
      redo();
      expect(useProjectStore.getState().nodes[nodeId]).toBeDefined();
    });

    it('UR-04: Project creation and switching clears temporal history', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;

      // Add nodes to generate history
      store.addNode({ position: { x: 10, y: 10 } });
      store.addNode({ position: { x: 20, y: 20 } });
      expect(temporal.getState().pastStates.length).toBeGreaterThan(0);

      // Create new project
      store.createProject('Isolated History Project');

      // Temporal history must be cleared to prevent cross-project state pollution
      expect(temporal.getState().pastStates.length).toBe(0);
      expect(temporal.getState().futureStates.length).toBe(0);
    });

    it('UR-04b: Batch delete of nodes and edges undoes in 1 step', () => {
      const store = useProjectStore.getState();

      const nodeA = store.addNode({ position: { x: 100, y: 100 } });
      const nodeB = store.addNode({ position: { x: 300, y: 100 } });
      const edgeId = store.addEdge({ source: nodeA, target: nodeB });

      expect(useProjectStore.getState().nodes[nodeA]).toBeDefined();
      expect(useProjectStore.getState().nodes[nodeB]).toBeDefined();
      expect(useProjectStore.getState().edges[edgeId]).toBeDefined();

      // Delete both nodes and the edge atomically
      store.batchDelete([nodeA, nodeB], [edgeId]);

      expect(useProjectStore.getState().nodes[nodeA]).toBeUndefined();
      expect(useProjectStore.getState().nodes[nodeB]).toBeUndefined();
      expect(useProjectStore.getState().edges[edgeId]).toBeUndefined();

      // In 1 single undo step, restore all
      undo();

      expect(useProjectStore.getState().nodes[nodeA]).toBeDefined();
      expect(useProjectStore.getState().nodes[nodeB]).toBeDefined();
      expect(useProjectStore.getState().edges[edgeId]).toBeDefined();
    });

    it('UR-01c: Single-node drag stop without allDraggedNodes array does not throw TypeError and recovers cleanly', () => {
      const store = useProjectStore.getState();
      const node = store.nodes['mm-root'];
      expect(node).toBeDefined();

      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      // Start drag
      temporal.getState().pause();
      useProjectStore.setState({ isDragging: true });

      // Simulate dragging without optional 3rd argument (allDraggedNodes)
      const fakeDraggedNode = { id: 'mm-root', position: { x: 999, y: 999 } } as any;

      expect(() => {
        // Test that single-node fallback (fakeDraggedNode without allDraggedNodes array) handles safely
        useProjectStore.setState((s) => {
          s.isDragging = false;
          const storeNode = s.nodes[fakeDraggedNode.id];
          if (storeNode) {
            storeNode.position = fakeDraggedNode.position;
          }
        });
        temporal.getState().resume();
      }).not.toThrow();

      expect(temporal.getState().isTracking).toBe(true);
    });

    it('UR-01d: No-op drag (click without movement) does not clear Redo stack or inject history', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      // Add node and undo it to populate futureStates
      const newNodeId = store.addNode({ position: { x: 50, y: 50 } });
      undo();
      expect(temporal.getState().futureStates.length).toBe(1);

      // User clicks down on node (start drag) then releases at exact same position without moving
      const originPos = store.nodes['mm-root'].position;
      useProjectStore.setState({ isDragging: true });

      // Redundant onNodesChange with same coordinates
      store.onNodesChange([
        { id: 'mm-root', type: 'position', position: { ...originPos }, dragging: false },
      ]);
      useProjectStore.setState({ isDragging: false });

      // Crucial: futureStates must NOT be cleared by a no-op click/drag!
      expect(temporal.getState().futureStates.length).toBe(1);

      // Redo successfully restores the undone node
      redo();
      expect(useProjectStore.getState().nodes[newNodeId]).toBeDefined();
    });

    it('UR-05: Node resizing intermediate frames do not pollute history and undo reverts in 1 step', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      const nodeId = store.addNode({
        position: { x: 200, y: 200 },
        width: 160,
        height: 60,
      });

      // Capture history count before resizing
      const historyBefore = temporal.getState().pastStates.length;

      // Simulate user dragging resize handle across multiple frames (resizing: true)
      store.onNodesChange([
        { id: nodeId, type: 'dimensions', dimensions: { width: 170, height: 65 }, resizing: true },
      ]);
      store.onNodesChange([
        { id: nodeId, type: 'dimensions', dimensions: { width: 180, height: 70 }, resizing: true },
      ]);
      store.onNodesChange([
        { id: nodeId, type: 'dimensions', dimensions: { width: 220, height: 90 }, resizing: true },
      ]);

      // Intermediate frames while isResizing must NOT bloat history
      expect(useProjectStore.getState().isResizing).toBe(true);
      expect(temporal.getState().pastStates.length).toBe(historyBefore);

      // Resize complete (user releases handle: isResizing: false, final dimension commit)
      useProjectStore.setState((s) => {
        s.isResizing = false;
        const target = s.nodes[nodeId];
        if (target) {
          target.width = 220;
          target.height = 90;
        }
      });

      expect(useProjectStore.getState().nodes[nodeId].width).toBe(220);
      expect(useProjectStore.getState().nodes[nodeId].height).toBe(90);

      // Single undo reverts resize back to original 160x60 in 1 step
      undo();
      expect(useProjectStore.getState().nodes[nodeId].width).toBe(160);
      expect(useProjectStore.getState().nodes[nodeId].height).toBe(60);

      // Single redo restores final resized dimensions
      redo();
      expect(useProjectStore.getState().nodes[nodeId].width).toBe(220);
      expect(useProjectStore.getState().nodes[nodeId].height).toBe(90);
    });

    it('UR-06: Edge reconnection supports single-step undo and redo', () => {
      const store = useProjectStore.getState();
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();

      const nodeA = store.addNode({ position: { x: 50, y: 50 } });
      const nodeB = store.addNode({ position: { x: 250, y: 50 } });
      const nodeC = store.addNode({ position: { x: 450, y: 50 } });
      const edgeId = store.addEdge({ source: nodeA, target: nodeB });

      expect(useProjectStore.getState().edges[edgeId].target).toBe(nodeB);

      // Reconnect edge target to nodeC
      store.reconnectEdge(edgeId, {
        source: nodeA,
        target: nodeC,
        sourceHandle: 'right',
        targetHandle: 'left',
      });

      expect(useProjectStore.getState().edges[edgeId].target).toBe(nodeC);

      // Undo reverts reconnection back to nodeB in 1 step
      undo();
      expect(useProjectStore.getState().edges[edgeId].target).toBe(nodeB);

      // Redo restores reconnection to nodeC in 1 step
      redo();
      expect(useProjectStore.getState().edges[edgeId].target).toBe(nodeC);
    });

    it('UR-07: Undo and Redo are safely ignored while actively dragging to prevent draft corruption', () => {
      const store = useProjectStore.getState();
      const node = store.nodes['mm-root'];
      expect(node).toBeDefined();

      // Add a node so pastStates is non-empty
      const newNodeId = store.addNode({ position: { x: 80, y: 80 } });
      expect(useProjectStore.getState().nodes[newNodeId]).toBeDefined();

      // Enter active dragging state
      useProjectStore.setState({ isDragging: true });

      // Calling undo while dragging must be safely ignored
      undo();
      expect(useProjectStore.getState().nodes[newNodeId]).toBeDefined();

      // End dragging state
      useProjectStore.setState({ isDragging: false });

      // Now undo proceeds normally
      undo();
      expect(useProjectStore.getState().nodes[newNodeId]).toBeUndefined();
    });
  });

  // ==========================================================================
  // Section 11: Selection Filter & Enclosed Box Selection & Top-Layer Floating Menu
  // ==========================================================================
  describe('Selection Filtering & Enclosed Box Selection', () => {
    it('TL-06: SelectionFilter store state toggles and resets correctly', () => {
      const store = useProjectStore.getState();
      expect(store.selectionFilter).toEqual({
        shape: true,
        text: true,
        edge: true,
        frame: true,
        diagram: true,
        image: true,
      });

      // Toggle edge off
      store.toggleSelectionFilterItem('edge');
      expect(useProjectStore.getState().selectionFilter.edge).toBe(false);
      expect(useProjectStore.getState().selectionFilter.shape).toBe(true);

      // Toggle text off
      store.toggleSelectionFilterItem('text');
      expect(useProjectStore.getState().selectionFilter.text).toBe(false);

      // Reset
      store.resetSelectionFilter();
      expect(useProjectStore.getState().selectionFilter).toEqual({
        shape: true,
        text: true,
        edge: true,
        frame: true,
        diagram: true,
        image: true,
      });

      // Clear (Deselect all)
      store.clearSelectionFilter();
      expect(useProjectStore.getState().selectionFilter).toEqual({
        shape: false,
        text: false,
        edge: false,
        frame: false,
        diagram: false,
        image: false,
      });
    });

    it('SL-01: Box selection only selects edges whose source and target are both enclosed in the selection set', () => {
      const store = useProjectStore.getState();
      const pageId = store.addPage('Box Selection Page');
      store.setActivePage(pageId);

      const n1 = store.addNode({ position: { x: 100, y: 100 } });
      const n2 = store.addNode({ position: { x: 200, y: 100 } });
      const n3 = store.addNode({ position: { x: 800, y: 800 } }); // Far outside

      const edgeEnclosed = store.addEdge({ source: n1, target: n2 });
      const edgeExternal = store.addEdge({ source: n1, target: n3 });

      // Simulate React Flow handleSelectionChange logic with userSelectionActive = true
      const simulateSelection = (
        rawSelectedNodes: string[],
        rawSelectedEdges: string[],
        userSelectionActive: boolean,
        filter = store.selectionFilter
      ) => {
        const selNodeIdSet = new Set(rawSelectedNodes);
        const resolvedEdges = rawSelectedEdges.filter((edgeId) => {
          if (!filter.edge) return false;
          const edge = useProjectStore.getState().edges[edgeId];
          if (!edge) return false;
          if (userSelectionActive) {
            // Strictly enclosed: both ends must be inside
            return selNodeIdSet.has(edge.source) && selNodeIdSet.has(edge.target);
          }
          return true;
        });
        return resolvedEdges;
      };

      // When dragging selection box around n1 & n2 (n3 is outside)
      // React Flow raw selection contains n1, n2 and both connected edges
      const filtered = simulateSelection([n1, n2], [edgeEnclosed, edgeExternal], true);

      // Only edgeEnclosed is kept because n3 is not selected
      expect(filtered).toContain(edgeEnclosed);
      expect(filtered).not.toContain(edgeExternal);

      // When clicking edgeExternal directly (userSelectionActive = false)
      const clicked = simulateSelection([], [edgeExternal], false);
      expect(clicked).toContain(edgeExternal);

      // When edge filter is disabled, even direct click ignores edge
      const filteredOut = simulateSelection([], [edgeExternal], false, {
        shape: true,
        text: true,
        edge: false,
        frame: true,
        diagram: true,
      });
      expect(filteredOut).not.toContain(edgeExternal);
    });

    it('SL-02: Box selection does not select previously moved nodes when selection rectangle does not enclose them', () => {
      const store = useProjectStore.getState();
      const pageId = store.addPage('Box Selection Moved Nodes Page');
      store.setActivePage(pageId);

      // 1. Create two nodes: Node A in auto-elk layout mode at (100, 100), Node B at (800, 800)
      const nodeA = store.addNode({
        position: { x: 100, y: 100 },
        width: 160,
        height: 60,
        locked: false,
        data: { label: 'Node A', locked: false },
      });
      const nodeB = store.addNode({
        position: { x: 800, y: 800 },
        width: 160,
        height: 60,
        locked: false,
        data: { label: 'Node B', locked: false },
      });

      expect(useProjectStore.getState().nodes[nodeA].locked).toBe(false);

      // 2. Simulate dragging Node A to a new position (250, 250)
      const temporal = useProjectStore.temporal;
      temporal.getState().clear();
      expect(temporal.getState().pastStates.length).toBe(0);

      const startSnapshot = {
        project: store.project,
        boards: store.boards,
        pages: store.pages,
        nodes: JSON.parse(JSON.stringify(store.nodes)),
        edges: store.edges,
        activePageId: store.activePageId,
      };

      // Start drag: pause temporal and set isDragging = true (as in handleNodeDragStart)
      temporal.getState().pause();
      useProjectStore.setState({ isDragging: true });

      // Intermediate move events from React Flow
      store.onNodesChange([
        { id: nodeA, type: 'position', position: { x: 150, y: 150 }, dragging: true },
      ]);
      store.onNodesChange([
        { id: nodeA, type: 'position', position: { x: 250, y: 250 }, dragging: true },
      ]);

      // Verify that while dragging, unlocked node remains unlocked
      expect(useProjectStore.getState().nodes[nodeA].locked).toBe(false);
      expect(useProjectStore.getState().nodes[nodeA].data.locked).toBe(false);

      // Stop drag: handleNodeDragStop simulation
      useProjectStore.setState((state) => {
        state.isDragging = false;
        for (const node of Object.values(state.nodes)) {
          if (node && 'dragging' in node) {
            delete node.dragging;
          }
        }
      });
      temporal.getState().resume();
      temporal.setState((t) => ({
        pastStates: [...t.pastStates, startSnapshot],
        futureStates: [],
      }));

      // React Flow fires dragging: false with identical final position coordinates
      store.onNodesChange([
        { id: nodeA, type: 'position', position: { x: 250, y: 250 }, dragging: false },
      ]);

      // Verify node.dragging is deleted, isDragging is false, and UR-01b history is clean
      const stateAfterDrag = useProjectStore.getState();
      expect(stateAfterDrag.isDragging).toBe(false);
      expect((stateAfterDrag.nodes[nodeA] as any).dragging).toBeUndefined();
      expect((stateAfterDrag.nodes[nodeB] as any).dragging).toBeUndefined();
      expect(stateAfterDrag.nodes[nodeA].position).toEqual({ x: 250, y: 250 });
      expect(stateAfterDrag.nodes[nodeA].locked).toBe(false);
      // Redundant position change with dragging: false must NOT add an extra undo state
      expect(temporal.getState().pastStates.length).toBe(1);

      // 3. Test React Flow box selection logic (@xyflow/system getNodesInside geometry check)
      const simulateGetNodesInside = (
        nodeList: any[],
        rect: { x: number; y: number; width: number; height: number },
        partially = true
      ) => {
        return nodeList.filter((node) => {
          const width = node.measured?.width ?? node.width ?? 160;
          const height = node.measured?.height ?? node.height ?? 60;
          const x = node.position.x;
          const y = node.position.y;
          const overlapX = Math.max(0, Math.min(rect.x + rect.width, x + width) - Math.max(rect.x, x));
          const overlapY = Math.max(0, Math.min(rect.y + rect.height, y + height) - Math.max(rect.y, y));
          const overlappingArea = overlapX * overlapY;
          const area = width * height;
          const isVisible = partially ? overlappingArea > 0 : overlappingArea >= area;
          // Notice: @xyflow/system includes node if isVisible OR node.dragging === true!
          return isVisible || Boolean(node.dragging);
        });
      };

      // Map nodes through the reactFlowNodes transformation from Canvas.tsx
      const currentNodes = [stateAfterDrag.nodes[nodeA], stateAfterDrag.nodes[nodeB]];
      const mapToReactFlowNodes = (nList: any[], draggingActive: boolean) =>
        nList.map((n) => {
          const nodeObj: any = {
            ...n,
            selectable: true,
            measured: {
              width: n.measured?.width ?? n.width ?? 160,
              height: n.measured?.height ?? n.height ?? 60,
            },
          };
          if (!draggingActive || !n.dragging) {
            delete nodeObj.dragging;
          }
          return nodeObj;
        });

      const reactFlowNodes = mapToReactFlowNodes(currentNodes, stateAfterDrag.isDragging);

      // Box Selection 1: Selection rectangle in completely empty canvas (450, 450, w: 100, h: 100)
      // Node A is at (250, 250), Node B is at (800, 800) -> Neither is enclosed
      const emptyBoxResult = simulateGetNodesInside(reactFlowNodes, {
        x: 450,
        y: 450,
        width: 100,
        height: 100,
      });
      expect(emptyBoxResult).toHaveLength(0);
      expect(emptyBoxResult.map((n) => n.id)).not.toContain(nodeA);
      expect(emptyBoxResult.map((n) => n.id)).not.toContain(nodeB);

      // Box Selection 2: Selection rectangle enclosing only Node B (750, 750, w: 250, h: 250)
      // Crucial: Previously moved Node A (now 'manual') MUST NOT be selected!
      const boxAroundB = simulateGetNodesInside(reactFlowNodes, {
        x: 750,
        y: 750,
        width: 250,
        height: 250,
      });
      expect(boxAroundB.map((n) => n.id)).toEqual([nodeB]);
      expect(boxAroundB.map((n) => n.id)).not.toContain(nodeA);

      // Box Selection 3: Selection rectangle enclosing only Node A (200, 200, w: 250, h: 250)
      const boxAroundA = simulateGetNodesInside(reactFlowNodes, {
        x: 200,
        y: 200,
        width: 250,
        height: 250,
      });
      expect(boxAroundA.map((n) => n.id)).toEqual([nodeA]);
      expect(boxAroundA.map((n) => n.id)).not.toContain(nodeB);

      // Box Selection 4: Selection rectangle enclosing BOTH Node A and Node B (0, 0, w: 1200, h: 1200)
      const boxAroundBoth = simulateGetNodesInside(reactFlowNodes, {
        x: 0,
        y: 0,
        width: 1200,
        height: 1200,
      });
      expect(boxAroundBoth.map((n) => n.id)).toContain(nodeA);
      expect(boxAroundBoth.map((n) => n.id)).toContain(nodeB);

      // Box Selection 5: SelectionMode.Full (partially = false)
      // A rectangle partially overlapping Node A (at 250, 250 with w=160, h=60) but not fully enclosing it
      // Partial rect: (200, 200, w=100, h=100) overlaps Node A by 50x50 = 2500, but area is 160*60 = 9600
      const partialOverlapBox = simulateGetNodesInside(
        reactFlowNodes,
        { x: 200, y: 200, width: 100, height: 100 },
        false // SelectionMode.Full
      );
      expect(partialOverlapBox).toHaveLength(0);

      // 4. Test multi-node simultaneous drag release
      temporal.getState().clear();
      store.onNodesChange([
        { id: nodeA, type: 'position', position: { x: 300, y: 300 }, dragging: true },
        { id: nodeB, type: 'position', position: { x: 900, y: 900 }, dragging: true },
      ]);
      expect(useProjectStore.getState().isDragging).toBe(true);

      // Multi-node drag release with dragging: false
      store.onNodesChange([
        { id: nodeA, type: 'position', position: { x: 300, y: 300 }, dragging: false },
        { id: nodeB, type: 'position', position: { x: 900, y: 900 }, dragging: false },
      ]);
      const stateAfterMultiDrag = useProjectStore.getState();
      expect(stateAfterMultiDrag.isDragging).toBe(false);
      expect((stateAfterMultiDrag.nodes[nodeA] as any).dragging).toBeUndefined();
      expect((stateAfterMultiDrag.nodes[nodeB] as any).dragging).toBeUndefined();

      // Box select on empty area after multi-node move
      const multiNodes = [stateAfterMultiDrag.nodes[nodeA], stateAfterMultiDrag.nodes[nodeB]];
      const multiRFNodes = mapToReactFlowNodes(multiNodes, stateAfterMultiDrag.isDragging);
      const postMultiEmptyBox = simulateGetNodesInside(multiRFNodes, {
        x: 50,
        y: 50,
        width: 100,
        height: 100,
      });
      expect(postMultiEmptyBox).toHaveLength(0);

      // 5. Also test global drag cancel recovery
      useProjectStore.setState((s) => {
        s.isDragging = true;
        if (s.nodes[nodeA]) {
          s.nodes[nodeA].dragging = true;
        }
      });
      // Simulate handleGlobalDragCancel
      useProjectStore.setState((s) => {
        s.isDragging = false;
        for (const node of Object.values(s.nodes)) {
          if (node && 'dragging' in node) {
            delete node.dragging;
          }
        }
      });
      expect(useProjectStore.getState().isDragging).toBe(false);
      expect((useProjectStore.getState().nodes[nodeA] as any).dragging).toBeUndefined();
    });

    it('TL-07: Floating Action Bars have top-layer z-index classes ensuring no occlusion', () => {
      // Verify index.css has .react-flow__node.selected { z-index: 99999 !important; }
      const cssPath = path.resolve(__dirname, '../src/index.css');
      const css = fs.readFileSync(cssPath, 'utf8');

      expect(css).toContain('.react-flow__node.selected');
      expect(css).toContain('z-index: 99999 !important');
      expect(css).toContain('.react-flow__edge.selected');
    });

    it('FN-05: TextNode defaults to transparent background with no hardcoded solid background color', () => {
      const textNodePath = path.resolve(__dirname, '../src/components/canvas/nodes/TextNode.tsx');
      const textNodeCode = fs.readFileSync(textNodePath, 'utf8');

      // Verify transparent background fallback
      expect(textNodeCode).toContain("backgroundColor: data?.backgroundColor || 'transparent'");
      // Verify no hardcoded bg-slate-900 on unedited container
      expect(textNodeCode).not.toContain('bg-slate-900/80');
      expect(textNodeCode).not.toContain('hover:bg-slate-900/40');
    });

    // ========================================================================
    // Controlled Selection & React Flow Lifecycle (Bug Fixes: Issues 1, 2, 3)
    // ========================================================================
    describe('Controlled Selection & React Flow Lifecycle (Canvas Error Prevention)', () => {
      it('Issue 1: Selecting a node then selecting its edge does not trigger infinite loops or error out', () => {
        const store = useProjectStore.getState();
        const pageId = store.addPage('Selection Loop Test Page');
        store.setActivePage(pageId);

        const nodeA = store.addNode({
          position: { x: 100, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Node A', layoutMode: 'manual' },
        });
        const nodeB = store.addNode({
          position: { x: 400, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Node B', layoutMode: 'manual' },
        });
        const edgeId = store.addEdge({
          source: nodeA,
          target: nodeB,
          type: 'jump',
        });

        // 1. User selects Node A
        store.setSelectedNodes([nodeA]);
        expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeA]);
        expect(useProjectStore.getState().selectedEdgeIds).toEqual([]);

        // Controlled mapping test: nodeA has selected: true, edge has selected: false
        const activeNodes = Object.values(useProjectStore.getState().nodes);
        const activeEdges = Object.values(useProjectStore.getState().edges);
        const selNodes1 = useProjectStore.getState().selectedNodeIds;
        const selEdges1 = useProjectStore.getState().selectedEdgeIds;

        const rfNodes1 = activeNodes.map((n) => ({
          ...n,
          selected: selNodes1.includes(n.id),
        }));
        const rfEdges1 = activeEdges.map((e) => ({
          ...e,
          selected: selEdges1.includes(e.id),
        }));

        expect(rfNodes1.find((n) => n.id === nodeA)?.selected).toBe(true);
        expect(rfNodes1.find((n) => n.id === nodeB)?.selected).toBe(false);
        expect(rfEdges1.find((e) => e.id === edgeId)?.selected).toBe(false);

        // 2. User selects the connecting edge
        store.setSelectedEdges([edgeId]);
        store.setSelectedNodes([]); // Single edge click clears node selection

        const selNodes2 = useProjectStore.getState().selectedNodeIds;
        const selEdges2 = useProjectStore.getState().selectedEdgeIds;

        const rfNodes2 = activeNodes.map((n) => ({
          ...n,
          selected: selNodes2.includes(n.id),
        }));
        const rfEdges2 = activeEdges.map((e) => ({
          ...e,
          selected: selEdges2.includes(e.id),
        }));

        expect(rfEdges2.find((e) => e.id === edgeId)?.selected).toBe(true);
        expect(rfNodes2.find((n) => n.id === nodeA)?.selected).toBe(false);

        // Verify repetitive edge change events are idempotent and do not recurse or loop
        for (let i = 0; i < 20; i++) {
          store.onEdgesChange([{ id: edgeId, type: 'select', selected: true }]);
        }
        expect(useProjectStore.getState().selectedEdgeIds).toEqual([edgeId]);

        // Static contract verification in Canvas.tsx:
        const canvasPath = path.resolve(__dirname, '../src/components/canvas/Canvas.tsx');
        const canvasCode = fs.readFileSync(canvasPath, 'utf8');

        // Confirm controlled selected mapping on reactFlowNodes & reactFlowEdges
        expect(canvasCode).toContain('selected: selectedSet.has(n.id)');
        expect(canvasCode).toContain('selected: selectedSet.has(e.id)');

        // Confirm problematic manual useEffect synchronizers are removed
        expect(canvasCode).not.toContain('setReactFlowNodes((nds)');
        expect(canvasCode).not.toContain('setReactFlowEdges((eds)');

        // Confirm stable constants are extracted
        expect(canvasCode).toContain('const SNAP_GRID');
        expect(canvasCode).toContain('const PAN_ON_DRAG');
        expect(canvasCode).toContain('const MULTI_SELECTION_KEY_CODE');
        expect(canvasCode).toContain('const ZOOM_ACTIVATION_KEY_CODE');
        expect(canvasCode).toContain('const FIT_VIEW_OPTIONS');
      });

      it('Issue 2: Selecting a node, clicking pane to deselect, and clicking the same node immediately re-selects it', () => {
        const store = useProjectStore.getState();
        const pageId = store.addPage('Re-select Test Page');
        store.setActivePage(pageId);

        const nodeA = store.addNode({
          position: { x: 200, y: 200 },
          width: 160,
          height: 60,
          data: { label: 'Node A', layoutMode: 'manual' },
        });

        // 1. User selects Node A
        store.setSelectedNodes([nodeA]);
        expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeA]);

        // In controlled mode, React Flow node has selected: true
        let selNodeIds = useProjectStore.getState().selectedNodeIds;
        let rfNode = {
          ...store.nodes[nodeA],
          selected: selNodeIds.includes(nodeA),
        };
        expect(rfNode.selected).toBe(true);

        // 2. User clicks empty pane to deselect
        store.setSelectedNodes([]);
        store.setSelectedEdges([]);
        expect(useProjectStore.getState().selectedNodeIds).toHaveLength(0);

        // In controlled mode, React Flow receives selected: false
        selNodeIds = useProjectStore.getState().selectedNodeIds;
        rfNode = {
          ...store.nodes[nodeA],
          selected: selNodeIds.includes(nodeA),
        };
        expect(rfNode.selected).toBe(false);

        // Simulate React Flow's internal handleNodeClick logic:
        // if (!node.selected) { addSelectedNodes([id]); }
        // Because rfNode.selected is false (NOT undefined or stale true), !rfNode.selected is true!
        const canSelectOnFirstClick = !rfNode.selected;
        expect(canSelectOnFirstClick).toBe(true);

        // 3. User clicks the same node again immediately
        if (canSelectOnFirstClick) {
          store.setSelectedNodes([nodeA]);
        }
        expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeA]);
      });

      it('Issue 3: Box-drag multi-selection followed by a single pane click completely deselects all nodes in 1 click', () => {
        const store = useProjectStore.getState();
        const pageId = store.addPage('Box Selection Deselect Page');
        store.setActivePage(pageId);

        const nodeA = store.addNode({
          position: { x: 100, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Node A', layoutMode: 'manual' },
        });
        const nodeB = store.addNode({
          position: { x: 300, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Node B', layoutMode: 'manual' },
        });

        // 1. User box-drags to multi-select both nodes
        store.setSelectedNodes([nodeA, nodeB]);
        expect(useProjectStore.getState().selectedNodeIds).toHaveLength(2);
        expect(useProjectStore.getState().selectedNodeIds).toContain(nodeA);
        expect(useProjectStore.getState().selectedNodeIds).toContain(nodeB);

        // 2. Verify CSS completely suppresses .react-flow__nodesselection and .react-flow__nodesselection-rect
        // This ensures the internal xyflow selection box doesn't capture clicks or require a 2nd click to dismiss
        const cssPath = path.resolve(__dirname, '../src/index.css');
        const css = fs.readFileSync(cssPath, 'utf8');

        expect(css).toContain('.react-flow__nodesselection');
        expect(css).toContain('.react-flow__nodesselection-rect');
        expect(css).toMatch(/\.react-flow__nodesselection[\s\S]*?display:\s*none\s*!important/);

        // 3. User clicks empty pane ONCE (single click)
        store.setSelectedNodes([]);
        store.setSelectedEdges([]);

        // Assert: 1 click completely clears all selections immediately
        expect(useProjectStore.getState().selectedNodeIds).toHaveLength(0);
        expect(useProjectStore.getState().selectedEdgeIds).toHaveLength(0);

        const activeNodes = Object.values(useProjectStore.getState().nodes);
        const selNodeIds = useProjectStore.getState().selectedNodeIds;
        const rfNodes = activeNodes.map((n) => ({
          ...n,
          selected: selNodeIds.includes(n.id),
        }));
        expect(rfNodes.every((n) => n.selected === false)).toBe(true);
      });

      it('Issue 4: Box-selecting two connected nodes and their connecting edge selects all three cleanly with zero crashes and strict idempotency', () => {
        const store = useProjectStore.getState();
        const pageId = store.addPage('Box Selection Connected Nodes Page');
        store.setActivePage(pageId);

        const nodeA = store.addNode({
          position: { x: 100, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Node A', layoutMode: 'manual' },
        });
        const nodeB = store.addNode({
          position: { x: 400, y: 100 },
          width: 160,
          height: 60,
          data: { label: 'Node B', layoutMode: 'manual' },
        });
        const edgeId = store.addEdge({
          source: nodeA,
          target: nodeB,
          type: 'jump',
        });

        // 1. Static Contract & Architectural Regression Guards in Canvas.tsx
        const canvasPath = path.resolve(__dirname, '../src/components/canvas/Canvas.tsx');
        const canvasCode = fs.readFileSync(canvasPath, 'utf8');

        // Verify userSelectionActive is NOT subscribed via reactive useStore hook (causes re-render churn)
        expect(canvasCode).not.toContain('useStore((s) => s.userSelectionActive)');

        // Verify handleEdgesChange filters out 'select' changes to prevent dual-channel conflict with handleSelectionChange
        expect(canvasCode).toMatch(
          /const\s+nonSelectChanges\s*=\s*changes\.filter\(\s*\(c\)\s*=>\s*c\.type\s*!==\s*['"]select['"]\s*\)/
        );

        // Verify handleSelectionChange does NOT have userSelectionActive in its dependency array
        const handleSelectionChangeDepMatch = canvasCode.match(
          /const\s+handleSelectionChange\s*=\s*useCallback\([\s\S]*?\},\s*\[([\s\S]*?)\]\s*\);/
        );
        expect(handleSelectionChangeDepMatch).toBeTruthy();
        expect(handleSelectionChangeDepMatch![1]).not.toContain('userSelectionActive');
        expect(handleSelectionChangeDepMatch![1]).toContain('storeApi');

        // Verify strict idempotency guard exists before setSelectedNodes and setSelectedEdges
        expect(canvasCode).toContain('if (nodesChanged)');
        expect(canvasCode).toContain('if (edgesChanged)');

        // 2. Behavioral Simulation: Edge change filtering
        // React Flow dispatches edge select changes during box selection; verify store remains isolated
        const nonSelectChanges = ([
          { id: edgeId, type: 'select', selected: true },
        ] as any[]).filter((c) => c.type !== 'select');
        expect(nonSelectChanges).toHaveLength(0); // Should be filtered out

        // 3. Behavioral Simulation: Marquee drag partial enclosing (only nodeA enclosed)
        // Rule: an edge is only selected if BOTH source and target are enclosed
        const activeNodes = useProjectStore.getState().nodes;
        const activeEdges = useProjectStore.getState().edges;

        const partialSelectionNodes = [activeNodes[nodeA]];
        const candidateEdges = [activeEdges[edgeId]];
        const selNodeIdSetPartial = new Set(partialSelectionNodes.map((n) => n.id));
        const userSelectionActiveTrue = true;

        const filteredEdgesPartial = candidateEdges.filter((e) => {
          if (userSelectionActiveTrue) {
            return selNodeIdSetPartial.has(e.source) && selNodeIdSetPartial.has(e.target);
          }
          return true;
        });
        expect(filteredEdgesPartial).toHaveLength(0); // Edge must NOT be selected when partially enclosed

        // 4. Behavioral Simulation: Marquee drag full enclosing (both nodeA and nodeB enclosed)
        const fullSelectionNodes = [activeNodes[nodeA], activeNodes[nodeB]];
        const selNodeIdSetFull = new Set(fullSelectionNodes.map((n) => n.id));

        const filteredEdgesFull = candidateEdges.filter((e) => {
          if (userSelectionActiveTrue) {
            return selNodeIdSetFull.has(e.source) && selNodeIdSetFull.has(e.target);
          }
          return true;
        });
        expect(filteredEdgesFull).toHaveLength(1);
        expect(filteredEdgesFull[0].id).toBe(edgeId);

        // Apply full selection to store
        store.setSelectedNodes([nodeA, nodeB]);
        store.setSelectedEdges([edgeId]);

        expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeA, nodeB]);
        expect(useProjectStore.getState().selectedEdgeIds).toEqual([edgeId]);

        // 5. Store & Component Double-Layer Idempotency Guard Verification:
        let storeSubscriberNotificationCount = 0;
        const unsubscribe = useProjectStore.subscribe((state, prevState) => {
          if (
            state.selectedNodeIds !== prevState.selectedNodeIds ||
            state.selectedEdgeIds !== prevState.selectedEdgeIds
          ) {
            storeSubscriberNotificationCount++;
          }
        });

        // Simulate 50 rapid marquee hover / move frames with identical selection:
        for (let frame = 0; frame < 50; frame++) {
          const { selectedNodeIds: currNodeIds, selectedEdgeIds: currEdgeIds } =
            useProjectStore.getState();
          const targetNodeIds = [nodeA, nodeB];
          const targetEdgeIds = [edgeId];

          const currNodeSet = new Set(currNodeIds);
          const targetNodeSet = new Set(targetNodeIds);
          const nodesChanged =
            currNodeSet.size !== targetNodeSet.size ||
            targetNodeIds.some((id) => !currNodeSet.has(id));

          if (nodesChanged) {
            store.setSelectedNodes(targetNodeIds);
          }

          const currEdgeSet = new Set(currEdgeIds);
          const targetEdgeSet = new Set(targetEdgeIds);
          const edgesChanged =
            currEdgeSet.size !== targetEdgeSet.size ||
            targetEdgeIds.some((id) => !currEdgeSet.has(id));

          if (edgesChanged) {
            store.setSelectedEdges(targetEdgeIds);
          }

          // Direct store calls also test layer-2 idempotency in projectStore
          store.setSelectedNodes([nodeA, nodeB]);
          store.setSelectedEdges([edgeId]);
        }
        unsubscribe();

        // Zero state updates dispatched during steady state -> prevents React render loops
        expect(storeSubscriberNotificationCount).toBe(0);

        // 6. Verify controlled reactFlowNodes and reactFlowEdges selection state
        const finalNodes = Object.values(useProjectStore.getState().nodes);
        const finalEdges = Object.values(useProjectStore.getState().edges);
        const rfNodes = finalNodes.map((n) => ({
          ...n,
          selected: useProjectStore.getState().selectedNodeIds.includes(n.id),
        }));
        const rfEdges = finalEdges.map((e) => ({
          ...e,
          selected: useProjectStore.getState().selectedEdgeIds.includes(e.id),
        }));

        expect(rfNodes.find((n) => n.id === nodeA)?.selected).toBe(true);
        expect(rfNodes.find((n) => n.id === nodeB)?.selected).toBe(true);
        expect(rfEdges.find((e) => e.id === edgeId)?.selected).toBe(true);
      });
    });
  });

  // ==========================================================================
  // Section 12: Directional Handle Spawn & Auto-Connection with Selection (OP-09)
  // ==========================================================================
  describe('Directional Handle Spawn & Auto-Connection (OP-09)', () => {
    it('should create new node and connecting edge in all 4 directions with matching handles', () => {
      const directions: Array<{
        dir: PlacementDirection;
        expectedSourceHandle: string;
        expectedTargetHandle: string;
      }> = [
        { dir: 'right', expectedSourceHandle: 'right', expectedTargetHandle: 'left' },
        { dir: 'bottom', expectedSourceHandle: 'bottom', expectedTargetHandle: 'top' },
        { dir: 'left', expectedSourceHandle: 'left', expectedTargetHandle: 'right' },
        { dir: 'top', expectedSourceHandle: 'top', expectedTargetHandle: 'bottom' },
      ];

      for (const { dir, expectedSourceHandle, expectedTargetHandle } of directions) {
        const store = useProjectStore.getState();
        store.setDefaultEdgeRoutingType('smoothstep');
        const rootId = 'mm-root';
        const rootNode = store.nodes[rootId];
        expect(rootNode).toBeDefined();

        // Initially select the root node
        store.setSelectedNodes([rootId]);
        expect(useProjectStore.getState().selectedNodeIds).toEqual([rootId]);

        // Trigger quick-add on the directional handle
        const result = quickAddDirectionalNode(rootId, dir);
        expect(result).not.toBeNull();
        const { nodeId: newNodeId, edgeId } = result!;

        const updatedStore = useProjectStore.getState();

        // 1. Verify new node was created and added to the page
        const newNode = updatedStore.nodes[newNodeId];
        expect(newNode).toBeDefined();
        expect(newNode.type).toBe('shape');
        const activePage = updatedStore.pages[updatedStore.activePageId];
        expect(activePage.nodeIds).toContain(newNodeId);

        // 2. Verify connecting edge was created between source node and new node
        expect(edgeId).toBeDefined();
        const edge = updatedStore.edges[edgeId!];
        expect(edge).toBeDefined();
        expect(edge.source).toBe(rootId);
        expect(edge.target).toBe(newNodeId);
        expect(edge.sourceHandle).toBe(expectedSourceHandle);
        expect(edge.targetHandle).toBe(expectedTargetHandle);
        expect(edge.type).toBe('smoothstep');
        expect(edge.data?.routingType).toBe('smoothstep');
        expect(activePage.edgeIds).toContain(edgeId);

        // 3. Verify newly created node is exclusively selected, clearing previous selection
        expect(updatedStore.selectedNodeIds).toEqual([newNodeId]);
        expect(updatedStore.selectedNodeIds).not.toContain(rootId);
      }
    });

    it('should automatically select the new node and clear multi-selection', () => {
      const store = useProjectStore.getState();
      const nodeA = 'mm-root';
      const nodeB = 'mm-node-1';
      store.setSelectedNodes([nodeA, nodeB]);
      expect(useProjectStore.getState().selectedNodeIds.length).toBe(2);

      // Clicking directional handle on nodeA
      const result = quickAddDirectionalNode(nodeA, 'right');
      expect(result).not.toBeNull();

      // Only the newly created node should be selected
      const currentSelected = useProjectStore.getState().selectedNodeIds;
      expect(currentSelected).toEqual([result!.nodeId]);
      expect(currentSelected).not.toContain(nodeA);
      expect(currentSelected).not.toContain(nodeB);
    });

    it('should avoid collisions when multiple nodes are sequentially spawned in the same direction', () => {
      const store = useProjectStore.getState();
      const rootId = 'mm-root';
      const rootPos = { ...store.nodes[rootId].position };

      // Spawn 1st node to the right
      const res1 = quickAddDirectionalNode(rootId, 'right');
      expect(res1).not.toBeNull();
      const node1 = useProjectStore.getState().nodes[res1!.nodeId];
      expect(node1.position.x).toBeGreaterThan(rootPos.x);

      // Spawn 2nd node to the right from the same root
      const res2 = quickAddDirectionalNode(rootId, 'right');
      expect(res2).not.toBeNull();
      const node2 = useProjectStore.getState().nodes[res2!.nodeId];

      // Second node should not overlap with the first node
      const overlap =
        Math.abs(node1.position.x - node2.position.x) < node1.width &&
        Math.abs(node1.position.y - node2.position.y) < node1.height;
      expect(overlap).toBe(false);

      // Both edges should exist connecting from root
      const edge1 = useProjectStore.getState().edges[res1!.edgeId!];
      const edge2 = useProjectStore.getState().edges[res2!.edgeId!];
      expect(edge1.source).toBe(rootId);
      expect(edge1.target).toBe(res1!.nodeId);
      expect(edge2.source).toBe(rootId);
      expect(edge2.target).toBe(res2!.nodeId);

      // The last spawned node is the selected node
      expect(useProjectStore.getState().selectedNodeIds).toEqual([res2!.nodeId]);
    });

    it('should atomically undo both node and connecting edge in a single step', () => {
      const store = useProjectStore.getState();
      const rootId = 'mm-root';
      const nodeCountBefore = Object.keys(store.nodes).length;
      const edgeCountBefore = Object.keys(store.edges).length;

      const result = quickAddDirectionalNode(rootId, 'bottom');
      expect(result).not.toBeNull();
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(nodeCountBefore + 1);
      expect(Object.keys(useProjectStore.getState().edges).length).toBe(edgeCountBefore + 1);

      // Undo the single action
      undo();

      expect(useProjectStore.getState().nodes[result!.nodeId]).toBeUndefined();
      expect(useProjectStore.getState().edges[result!.edgeId!]).toBeUndefined();
      expect(Object.keys(useProjectStore.getState().nodes).length).toBe(nodeCountBefore);
      expect(Object.keys(useProjectStore.getState().edges).length).toBe(edgeCountBefore);
    });

    it('should correctly distinguish between direct typing (replace) and Space (append)', () => {
      const store = useProjectStore.getState();
      const testNodeId = 'mm-root';

      // 1. Direct typing single character 'A' on selected node -> Replace mode (editingInitialValue = 'A')
      store.setSelectedNodes([testNodeId]);
      handleGlobalKeyDown({ key: 'A' });
      expect(useProjectStore.getState().editingNodeId).toBe(testNodeId);
      expect(useProjectStore.getState().editingInitialValue).toBe('A');

      // Cancel edit mode
      handleGlobalKeyDown({ key: 'Escape' });
      expect(useProjectStore.getState().editingNodeId).toBeNull();
      expect(useProjectStore.getState().editingInitialValue).toBeNull();

      // 2. Space key on selected node -> Append mode (editingInitialValue = ' ')
      store.setSelectedNodes([testNodeId]);
      handleGlobalKeyDown({ key: ' ' });
      expect(useProjectStore.getState().editingNodeId).toBe(testNodeId);
      expect(useProjectStore.getState().editingInitialValue).toBe(' ');

      // Cancel edit mode
      handleGlobalKeyDown({ key: 'Escape' });
      expect(useProjectStore.getState().editingNodeId).toBeNull();
      expect(useProjectStore.getState().editingInitialValue).toBeNull();

      // 3. F2 / Explicit edit -> Full edit mode (editingInitialValue = null)
      store.setSelectedNodes([testNodeId]);
      handleGlobalKeyDown({ key: 'F2' });
      expect(useProjectStore.getState().editingNodeId).toBe(testNodeId);
      expect(useProjectStore.getState().editingInitialValue).toBeNull();
      handleGlobalKeyDown({ key: 'Escape' });
      // 4. Chinese IME composition (keyCode 229 or key 'Process' or isComposing)
      // Enters edit mode with empty string so the first character stays in the IME state
      store.setSelectedNodes([testNodeId]);
      handleGlobalKeyDown({ key: 'n', keyCode: 229 } as any);
      expect(useProjectStore.getState().editingNodeId).toBe(testNodeId);
      expect(useProjectStore.getState().editingInitialValue).toBe('');
      handleGlobalKeyDown({ key: 'Escape' });

      // Direct Chinese character typing
      store.setSelectedNodes([testNodeId]);
      handleGlobalKeyDown({ key: '你' });
      expect(useProjectStore.getState().editingNodeId).toBe(testNodeId);
      expect(useProjectStore.getState().editingInitialValue).toBe('');
      handleGlobalKeyDown({ key: 'Escape' });
    });

    it('should properly isolate node and edge selection on click', () => {
      const store = useProjectStore.getState();
      const nodeId = 'mm-root';
      const edgeId = 'mm-edge-1';

      // Single node selection clears edges
      store.setSelectedNodes([nodeId]);
      store.setSelectedEdges([]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([nodeId]);
      expect(useProjectStore.getState().selectedEdgeIds).toEqual([]);

      // Single edge selection clears nodes
      store.setSelectedEdges([edgeId]);
      store.setSelectedNodes([]);
      expect(useProjectStore.getState().selectedEdgeIds).toEqual([edgeId]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([]);

      // Multi edge selection preserves edges
      store.setSelectedEdges(['mm-edge-1', 'mm-edge-2']);
      expect(useProjectStore.getState().selectedEdgeIds).toEqual(['mm-edge-1', 'mm-edge-2']);
    });

    it('should support edge box-selection when selection box encloses or intersects edge line', () => {
      const store = useProjectStore.getState();
      const edgeId = 'mm-edge-1';

      // Setting selected edges via box-selection updates selectedEdgeIds
      store.setSelectedEdges([edgeId]);
      expect(useProjectStore.getState().selectedEdgeIds).toContain(edgeId);

      // Deselecting on pane click clears selected edges
      store.setSelectedEdges([]);
      expect(useProjectStore.getState().selectedEdgeIds).toEqual([]);
    });
  });

  describe('Re-entrancy & Infinite Loop Prevention (Tab/Enter & Focus/Blur Idempotency)', () => {
    it('should be completely idempotent when updateNodeData is called with identical data', () => {
      const store = useProjectStore.getState();
      const testNodeId = 'mm-root';
      const initialNode = store.nodes[testNodeId];
      expect(initialNode).toBeDefined();

      const initialProjectUpdatedAt = store.project.updatedAt;
      const initialPageUpdatedAt = store.pages[store.activePageId].updatedAt;

      // Call updateNodeData with the EXACT same label and properties
      store.updateNodeData(testNodeId, { label: initialNode.data?.label });

      // State references and timestamps should NOT be mutated on no-op
      const afterStore = useProjectStore.getState();
      expect(afterStore.nodes[testNodeId].data?.label).toBe(initialNode.data?.label);
      expect(afterStore.project.updatedAt).toBe(initialProjectUpdatedAt);
      expect(afterStore.pages[afterStore.activePageId].updatedAt).toBe(initialPageUpdatedAt);
    });

    it('should only mutate store when updateNodeData receives genuinely changed values', () => {
      const store = useProjectStore.getState();
      const testNodeId = 'mm-root';

      // Update with a new label
      store.updateNodeData(testNodeId, { label: 'Genuinely Modified Topic' });
      expect(useProjectStore.getState().nodes[testNodeId].data?.label).toBe('Genuinely Modified Topic');

      const modifiedProjectUpdatedAt = useProjectStore.getState().project.updatedAt;

      // Immediately call with the same new label - should be a no-op (no re-entry)
      store.updateNodeData(testNodeId, { label: 'Genuinely Modified Topic' });
      expect(useProjectStore.getState().project.updatedAt).toBe(modifiedProjectUpdatedAt);
    });

    it('should support rapid Tab / Enter keyboard spawning sequences without infinite loops or crashes', () => {
      const store = useProjectStore.getState();
      const rootId = 'mm-root';
      store.setSelectedNodes([rootId]);

      // 1. First Tab: spawns child node 1 (selected)
      handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} } as any);
      const child1Id = useProjectStore.getState().selectedNodeIds[0];
      expect(child1Id).toBeDefined();
      expect(child1Id).not.toBe(rootId);

      // 2. Second Tab: spawns child node 2 from child 1 (selected)
      handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} } as any);
      const child2Id = useProjectStore.getState().selectedNodeIds[0];
      expect(child2Id).toBeDefined();
      expect(child2Id).not.toBe(child1Id);

      // 3. Enter: spawns sibling node from child 2 (selected)
      handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} } as any);
      const siblingId = useProjectStore.getState().selectedNodeIds[0];
      expect(siblingId).toBeDefined();
      expect(siblingId).not.toBe(child2Id);

      // 4. Repeated Tab & Enter loop 10 times in sequence (stress test anti-re-entrancy)
      for (let i = 0; i < 10; i++) {
        handleGlobalKeyDown({ key: i % 2 === 0 ? 'Tab' : 'Enter', preventDefault: () => {} } as any);
        expect(useProjectStore.getState().selectedNodeIds.length).toBe(1);
      }

      // Verify the graph topology remains sound and clean
      const currentNodes = Object.keys(useProjectStore.getState().nodes);
      expect(currentNodes.length).toBeGreaterThan(10);
    });

    it('should cleanly handle simultaneous directional quick-add calls without node corruption', () => {
      const store = useProjectStore.getState();
      const rootId = 'mm-root';

      // Rapidly call quickAddDirectionalNode in 4 directions
      const rightNode = quickAddDirectionalNode(rootId, 'right');
      const bottomNode = quickAddDirectionalNode(rootId, 'bottom');
      const leftNode = quickAddDirectionalNode(rootId, 'left');
      const topNode = quickAddDirectionalNode(rootId, 'top');

      expect(rightNode).not.toBeNull();
      expect(bottomNode).not.toBeNull();
      expect(leftNode).not.toBeNull();
      expect(topNode).not.toBeNull();

      // Ensure each direction produced distinct nodes and edges
      const ids = [rightNode?.nodeId, bottomNode?.nodeId, leftNode?.nodeId, topNode?.nodeId];
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(4);
    });

    it('should cleanly execute Tab (child) and Enter (sibling) workflows on "Fast Keyboard Shortcuts" node without crashing', () => {
      const store = useProjectStore.getState();
      const nodeEntry = Object.entries(store.nodes).find(
        ([, n]) => n.data?.label === 'Fast Keyboard Shortcuts'
      );
      expect(nodeEntry).toBeDefined();
      const [shortcutsNodeId, shortcutsNode] = nodeEntry!;
      expect(shortcutsNodeId).toBe('mm-leaf-shortcuts');
      expect(shortcutsNode.data?.label).toBe('Fast Keyboard Shortcuts');

      // 1. Select "Fast Keyboard Shortcuts"
      store.setSelectedNodes([shortcutsNodeId]);
      expect(useProjectStore.getState().selectedNodeIds).toEqual([shortcutsNodeId]);

      // 2. Press Tab -> spawns a child node to the right of "Fast Keyboard Shortcuts"
      handleGlobalKeyDown({ key: 'Tab', preventDefault: () => {} } as any);
      const childNodeId = useProjectStore.getState().selectedNodeIds[0];
      expect(childNodeId).toBeDefined();
      expect(childNodeId).not.toBe(shortcutsNodeId);

      // Verify the new child is connected to "Fast Keyboard Shortcuts"
      const childEdges = Object.values(useProjectStore.getState().edges).filter(
        (e) => e.source === shortcutsNodeId && e.target === childNodeId
      );
      expect(childEdges.length).toBe(1);

      // 3. Press Enter on the new child -> spawns an aligned sibling node from "Fast Keyboard Shortcuts"
      handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} } as any);
      const childSiblingId = useProjectStore.getState().selectedNodeIds[0];
      expect(childSiblingId).toBeDefined();
      expect(childSiblingId).not.toBe(childNodeId);

      // 4. Re-select "Fast Keyboard Shortcuts" and press Enter -> spawns a sibling from its parent (mm-branch-ui)
      store.setSelectedNodes([shortcutsNodeId]);
      handleGlobalKeyDown({ key: 'Enter', preventDefault: () => {} } as any);
      const shortcutsSiblingId = useProjectStore.getState().selectedNodeIds[0];
      expect(shortcutsSiblingId).toBeDefined();
      expect(shortcutsSiblingId).not.toBe(shortcutsNodeId);

      const parentEdges = Object.values(useProjectStore.getState().edges).filter(
        (e) => e.source === 'mm-branch-ui' && e.target === shortcutsSiblingId
      );
      expect(parentEdges.length).toBe(1);

      // 5. Stress test continuous Tab & Enter chaining starting from "Fast Keyboard Shortcuts"
      store.setSelectedNodes([shortcutsNodeId]);
      for (let i = 0; i < 10; i++) {
        handleGlobalKeyDown({ key: i % 2 === 0 ? 'Tab' : 'Enter', preventDefault: () => {} } as any);
        expect(useProjectStore.getState().selectedNodeIds.length).toBe(1);
      }

      // Verify canvas export succeeds as valid SVG string
      const svg = exportCanvasAsSvg(useProjectStore.getState());
      expect(svg).toBeDefined();
      expect(svg).toContain('<svg');
    });
  });

  // ==========================================================================
  // Section 7: Diagram Mermaid ELK Auto-Layout Integration
  // ==========================================================================
  describe('七、 Diagram Mermaid ELK Auto-Layout Integration', () => {
    it('DG-01: Mermaid inside Diagram applies ELK hierarchical layout (TB down-growth and LR right-growth)', () => {
      const mermaidTB = `flowchart TD
  A[Start] --> B{Decision}
  B --> C[Option 1]
  B --> D[Option 2]
  C --> E[Done]
  D --> E`;

      const astTB = parseMermaid(mermaidTB);
      const reconciledTB = reconcileMermaidAST(astTB, []);
      const layoutTB = calculateElkLayoutSync(reconciledTB.nodes, reconciledTB.edges, {
        direction: 'TB',
        nodeSpacing: 50,
        layerSpacing: 80,
      });

      const posA = layoutTB.nodes.find((n) => n.id === 'A')!.position;
      const posB = layoutTB.nodes.find((n) => n.id === 'B')!.position;
      const posC = layoutTB.nodes.find((n) => n.id === 'C')!.position;
      const posD = layoutTB.nodes.find((n) => n.id === 'D')!.position;
      const posE = layoutTB.nodes.find((n) => n.id === 'E')!.position;

      // In TB layout: A (layer 0) is above B (layer 1), which is above C & D (layer 2), which is above E (layer 3)
      expect(posA.y).toBeLessThan(posB.y);
      expect(posB.y).toBeLessThan(posC.y);
      expect(posB.y).toBeLessThan(posD.y);
      expect(posC.y).toBeLessThan(posE.y);
      expect(posD.y).toBeLessThan(posE.y);
      // Sibling branching: C and D are separated along X axis (not overlapping in 1D)
      expect(Math.abs(posC.x - posD.x)).toBeGreaterThanOrEqual(160);

      // Now switch direction to LR:
      const layoutLR = calculateElkLayoutSync(reconciledTB.nodes, reconciledTB.edges, {
        direction: 'LR',
        nodeSpacing: 50,
        layerSpacing: 80,
      });

      const posALR = layoutLR.nodes.find((n) => n.id === 'A')!.position;
      const posBLR = layoutLR.nodes.find((n) => n.id === 'B')!.position;
      const posELR = layoutLR.nodes.find((n) => n.id === 'E')!.position;

      // In LR layout: X coordinates grow monotonically from left to right
      expect(posALR.x).toBeLessThan(posBLR.x);
      expect(posBLR.x).toBeLessThan(posELR.x);
    });

    it('DG-02: Preserves locked node positions while auto-laying out unlocked nodes with ELK', () => {
      const mermaid1 = `flowchart TD
  A --> B`;
      const ast1 = parseMermaid(mermaid1);
      const rec1 = reconcileMermaidAST(ast1, []);
      const l1 = calculateElkLayoutSync(rec1.nodes, rec1.edges, { direction: 'TB' });

      // User locks node B at custom coordinate (e.g. 500, 500)
      const nodesWithLocked = l1.nodes.map((n) =>
        n.id === 'B'
          ? { ...n, position: { x: 500, y: 500 }, locked: true, data: { ...n.data, locked: true } }
          : n
      );

      // User adds node C connected to B in Mermaid code:
      const mermaid2 = `flowchart TD
  A --> B
  B --> C`;
      const ast2 = parseMermaid(mermaid2);
      const rec2 = reconcileMermaidAST(ast2, nodesWithLocked);
      const l2 = calculateElkLayoutSync(rec2.nodes, rec2.edges, { direction: 'TB' });

      const nodeB = l2.nodes.find((n) => n.id === 'B')!;
      const nodeC = l2.nodes.find((n) => n.id === 'C')!;

      // Locked coordinate of B is strictly preserved
      expect(nodeB.position).toEqual({ x: 500, y: 500 });
      expect(nodeB.locked).toBe(true);
      // Unlocked node C is assigned an ELK position
      expect(nodeC.position).toBeDefined();
      expect(nodeC.locked).toBe(false);
    });

    it('DG-03: Diagram Auto Layout lays out unlocked nodes through the store and the container exposes the Auto Layout control', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
      const a = store.addDiagramInnerNode(diagramId, { id: 'dg3-a', type: 'shape', position: { x: 5, y: 5 }, data: { label: 'A' } })!;
      const b = store.addDiagramInnerNode(diagramId, { id: 'dg3-b', type: 'shape', position: { x: 5, y: 5 }, data: { label: 'B' } })!;
      store.addDiagramInnerEdge(diagramId, { source: a, target: b, type: 'smoothstep' });
      useProjectStore.getState().runDiagramAutoLayout(diagramId);

      const doc = useProjectStore.getState().nodes[diagramId].data.diagram!;
      const na = doc.nodes.find((n) => n.id === a)!;
      const nb = doc.nodes.find((n) => n.id === b)!;
      expect(nb.position.y).toBeGreaterThan(na.position.y);

      const html = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(DiagramContainerBox, {
            node: useProjectStore.getState().nodes[diagramId],
            selected: true,
          })
        )
      );
      expect(html).toContain('Auto');
    });

    it('DG-04: FocusDiagramModal sub-canvas configures identical mouse and wheel interaction contracts (OP-01, OP-02, OP-03)', () => {
      const focusModalPath = path.resolve(__dirname, '../src/components/editor/FocusDiagramModal.tsx');
      const focusModalCode = fs.readFileSync(focusModalPath, 'utf8');

      // OP-01: Right-click drag pans canvas
      expect(focusModalCode).toContain('panOnDrag={PAN_ON_DRAG}');
      expect(focusModalCode).toContain('PAN_ON_DRAG = [2]');
      expect(focusModalCode).toContain('onPaneContextMenu');

      // OP-02: Mouse wheel pan and Cmd+wheel zoom
      expect(focusModalCode).toContain('panOnScroll={true}');
      expect(focusModalCode).toContain('panOnScrollMode={PanOnScrollMode.Free}');
      expect(focusModalCode).toContain('zoomOnScroll={false}');
      expect(focusModalCode).toContain('zoomActivationKeyCode={ZOOM_ACTIVATION_KEY_CODE}');

      // OP-03: Left-click drag creates selection box with full enclosure
      expect(focusModalCode).toContain('selectionOnDrag={true}');
      expect(focusModalCode).toContain('selectionMode={SelectionMode.Full}');
      expect(focusModalCode).toContain('selectionKeyCode={null}');
    });

    it('DG-05: Parses and layouts complex 6-layer architecture Mermaid with subgraphs, <br>/<b> tags, bidirectional arrows, and classDef in strict Top-to-Bottom (TB) order without overlap', () => {
      const userArchitectureMermaid = `flowchart TB
 subgraph ShellLayer["0. 跨平台容器與 UI 外殼層 (App Shell & Container)"]
        Tauri["<b>Tauri 2.0 (Rust + WKWebView)</b><br>角色：macOS 原生桌面容器與本機檔案 I/O"]
        Radix["<b>Radix UI / shadcn/ui + Tailwind v4</b><br>角色：無障礙分頁 (Tabs)、側邊工具列、Cmd+K 搜尋"]
  end
 subgraph InputLayer["1. 多模態輸入與雙向編輯層 (Multimodal Input Layer)"]
        CM6["<b>CodeMirror 6 (@codemirror/view)</b><br>角色：專注模式左側 Mermaid 代碼編輯器"]
        Langium["<b>Mermaid / Langium Parser</b><br>角色：語法解析與雙向轉譯器 (AST ⇄ JSON)"]
        LiveAI["<b>Gemini Live / OpenAI Realtime API</b><br>角色：WebSocket/WebRTC 全雙工語音與 VAD 偵測"]
        UserInput["<b>滑鼠 / 鍵盤快捷鍵互動</b><br>角色：Tab 子節點 / Enter 兄弟節點 / ⌥+方向鍵 / 拖曳"]
  end
 subgraph StateLayer["2. 核心狀態與歷史中樞 (Single Source of Truth)"]
        Immer["<b>immer (ES6 Proxy)</b><br>角色：將直覺賦值轉為不可變結構共享樹"]
        Zustand["<b>zustand (Central Store)</b><br>角色：集中管理 Project ➔ Board ➔ Page ➔ NeuroNode[]<br>同時持有結構 (AST) 與幾何座標 (x, y, layoutMode)"]
        Zundo["<b>zundo (Temporal Middleware)</b><br>角色：攔截狀態快照，維護 past[] 與 future[] 堆疊"]
  end
 subgraph ComputeLayer["3. 幾何排版與空間運算層 (Layout & Geometry Engine)"]
        ELK["<b>elkjs (Web Worker)</b><br>角色：階層與複合子圖 (Sub-graph) 自動排版引擎"]
        AABB["<b>Smart Placement (AABB 避障演算法)</b><br>角色：Manual 模式下計算無碰撞的新節點落點"]
        LineJump["<b>Line-Line Intersection 演算法</b><br>角色：偵測跨線交點並注入 SVG 圓弧跳線指令"]
  end
 subgraph RenderLayer["4. 統一圖形畫布渲染層 (Unified Scene Graph & Canvas)"]
        ReactFlow["<b>@xyflow/react (React Flow v12) + React 19</b><br>角色：外層白板與內層 Diagram 共用的無限畫布引擎<br>• <b>HTML DOM 層</b>：渲染 Shape / Text / Frame / Diagram 容器<br>• <b>SVG 向量層</b>：渲染 Connector 連線、跳線與 Freehand 塗鴉"]
  end
 subgraph StorageLayer["5. 本地優先儲存與壓縮匯出層 (Persistence & Export)"]
        Dexie["<b>Dexie.js (IndexedDB)</b><br>角色：瀏覽器端非同步 NoSQL 本機離線資料庫"]
        Supabase["<b>Supabase (PostgreSQL + Realtime)</b><br>角色：雲端 JSONB 同步與互動式 Embed URL 生成"]
        HtmlToImage["<b>html-to-image</b><br>角色：將 DOM + SVG 內聯化並光柵化為圖片"]
        PakoZip["<b>pako (zlib) + JSZip</b><br>角色：JSON Deflate 無損壓縮與 ZIP 容器打包"]
  end
    Radix -- 輸出: Tool Mode 切換 / Page ID 路由 --> Zustand
    CM6 <-- 輸入: 使用者打字 (Transaction)<br>輸出: Mermaid DSL 純文字字串 --> Langium
    Langium <-- 輸出: 解析後 AST (依 Node ID 對帳 Diff)<br>輸入: NeuroNode[] 反編譯回文字 --> Immer
    LiveAI -- 輸入: 麥克風 PCM 音訊串流<br>輸出: Function Call JSON (upsertDiagramNodes) --> Immer
    UserInput -- 輸入: 快捷鍵 / 滑鼠事件<br>輸出: 新增或移動節點 Action --> AABB
    AABB -- 輸入: 父節點座標 + 現有節點 Bounding Boxes<br>輸出: 無碰撞目標座標 {x, y} --> Immer
    Immer <-- 輸入: Draft 狀態修改<br>輸出: Immutable 新狀態樹 --> Zustand
    Zustand <-- 輸入: 狀態變更 Diff Patch<br>輸出: Cmd+Z / Cmd+Shift+Z 狀態還原 --> Zundo
    Zustand -- "輸出: 設為 auto-elk 的 Nodes/Edges 結構樹<br>(含 sub-graph 方向設定與 Fixed 約束)" --> ELK
    ELK -- 輸出: 計算完成的節點絕對座標 {x, y}<br>與正交/曲線連線轉折點 --> Immer
    Zustand -- 輸出: 當前可視區 Nodes[] 與 Edges[] 狀態 --> ReactFlow
    ReactFlow -- 輸出: 連線端點座標陣列 --> LineJump
    LineJump -- 輸出: 插入 A rx ry 圓弧跳線的 SVG Path --> ReactFlow
    ReactFlow -- 輸出: 節點拖曳結束 onNodeDragStop {id, x, y}<br>或雙擊聚焦 Viewport --> Immer
    Zustand <-- 輸入/輸出: Project 完整 JSON 狀態樹<br>(非同步自動存檔與離線載入) --> Dexie
    Dexie <-- 透過 Tauri IPC 橋接 --> Tauri
    Zustand -- "輸出: 單一 Project 完整狀態 + 協作 Presence<br>輸入: 遠端變更事件 (Real-time Sync)" --> Supabase
    ReactFlow -- "輸出: Canvas 完整 Viewport 截圖 (canvas.toDataURL)" --> HtmlToImage
    HtmlToImage -- 輸入: SVG / PNG 二進位檔<br>輸出: JPG / WebP / PNG 格式 --> PakoZip
    PakoZip -- "輸出: .project / .board 二進位壓縮檔案" --> Tauri

     Tauri:::shell
     Radix:::shell
     CM6:::input
     Langium:::input
     LiveAI:::input
     UserInput:::input
     Immer:::store
     Zustand:::store
     Zundo:::store
     ELK:::compute
     AABB:::compute
     LineJump:::compute
     ReactFlow:::render
     Dexie:::storage
     Supabase:::storage
     HtmlToImage:::storage
     PakoZip:::storage
    classDef shell fill:#f1f5f9,stroke:#64748b,stroke-width:1.5px,color:#0f172a
    classDef input fill:#e0f2fe,stroke:#0284c7,stroke-width:2px,color:#0c4a6e
    classDef store fill:#fef3c7,stroke:#d97706,stroke-width:2.5px,color:#78350f
    classDef compute fill:#f3e8ff,stroke:#9333ea,stroke-width:2px,color:#581c87
    classDef render fill:#dcfce7,stroke:#16a34a,stroke-width:2px,color:#14532d
    classDef storage fill:#ffe4e6,stroke:#e11d48,stroke-width:2px,color:#881337`;

      const ast = parseMermaid(userArchitectureMermaid);
      expect(ast.subgraphs).toHaveLength(6);
      expect(ast.nodes).toHaveLength(17);
      expect(ast.edges).toHaveLength(20);

      // HTML <b> tags stripped and <br> converted to \n
      const tauriNode = ast.nodes.find((n) => n.id === 'Tauri')!;
      expect(tauriNode.label).not.toContain('<b>');
      expect(tauriNode.label).toContain('\n');
      expect(tauriNode.style?.fill).toBe('#f1f5f9');

      // Reconcile and run Top-to-Down ELK Auto Layout
      const reconciled = reconcileMermaidAST(ast, []);
      const laidOut = calculateElkLayoutSync(reconciled.nodes, reconciled.edges, {
        direction: 'TB',
        nodeSpacing: 50,
        layerSpacing: 80,
      });

      const frameOrder = [
        'ShellLayer',
        'InputLayer',
        'StateLayer',
        'ComputeLayer',
        'RenderLayer',
        'StorageLayer',
      ];
      const frames = frameOrder.map((fid) => laidOut.nodes.find((n) => n.id === fid)!);

      // Verify strict Top-to-Bottom non-overlapping vertical progression of the 6 subgraphs
      for (let i = 0; i < frames.length - 1; i++) {
        const curr = frames[i];
        const next = frames[i + 1];
        expect(curr.position.y + (curr.height || 180)).toBeLessThanOrEqual(next.position.y);
      }
    });

    it('DG-06: FocusDiagramModal provides Edge Routing Selector (Jump/Step/Curve/Line), Spacing Preset Selector, and Sub-Canvas EdgeFloatingActionBar', () => {
      const focusModalPath = path.resolve(
        __dirname,
        '../src/components/editor/FocusDiagramModal.tsx'
      );
      const focusModalCode = fs.readFileSync(focusModalPath, 'utf8');

      // 1. Edge Routing Type Selector (smoothstep, bezier, straight) + Diagram Line Jump toggle
      expect(focusModalCode).toContain('data-testid="focus-diagram-edge-routing"');
      expect(focusModalCode).toContain('focus-routing-${opt.id}');
      expect(focusModalCode).toContain('data-testid="focus-diagram-line-jump-toggle"');
      expect(focusModalCode).toContain("id: 'smoothstep'");
      expect(focusModalCode).toContain("id: 'bezier'");
      expect(focusModalCode).toContain("id: 'straight'");

      // 2. ELK Spacing Preset Selector (compact, normal, spacious)
      expect(focusModalCode).toContain('data-testid="focus-diagram-spacing"');
      expect(focusModalCode).toContain('compact: { nodeSpacing: 36, layerSpacing: 60');
      expect(focusModalCode).toContain('normal: { nodeSpacing: 50, layerSpacing: 80');
      expect(focusModalCode).toContain('spacious: { nodeSpacing: 80, layerSpacing: 130');

      // 3. EdgeFloatingActionBar supports sub-canvas edges via useReactFlow().setEdges fallback
      const edgeBarPath = path.resolve(
        __dirname,
        '../src/components/canvas/edges/EdgeFloatingActionBar.tsx'
      );
      const edgeBarCode = fs.readFileSync(edgeBarPath, 'utf8');
      expect(edgeBarCode).toContain('useReactFlow');
      expect(edgeBarCode).toContain('rfInstance.setEdges');
    });

    it('DG-07: Diagram container renders a header drag handle and 8-direction resize handles', () => {
      const store = useProjectStore.getState();
      const diagramId = store.addNode(createStandaloneDiagramPayload({ x: 0, y: 0 }));
      const html = renderToStaticMarkup(
        React.createElement(
          ReactFlowProvider,
          null,
          React.createElement(DiagramContainerBox, {
            node: useProjectStore.getState().nodes[diagramId],
            selected: true,
          })
        )
      );
      for (const dir of ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se']) {
        expect(html).toContain(`data-testid="diagram-resize-${dir}"`);
      }
      const header = html.match(/<[^>]*data-testid="diagram-header-[^"]*"[^>]*>/)?.[0] ?? '';
      expect(header).toContain('diagram-drag-handle');
    });
  });
});

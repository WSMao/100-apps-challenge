import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '../src/store/projectStore.ts';
import { PageTabs, PageTabContextMenu } from '../src/components/workspace/PageTabs.tsx';
import {
  CreativeNeuroDB,
  saveAsset,
  getAsset,
  saveProjectToDb, openProjectId } from '../src/db/index.ts';
import {
  serializePageForClipboard,
  parsePageClipboardPayload,
} from '../src/utils/pageClipboard.ts';

describe('Issue #53: Page Tab Context Menu & Drag-and-Drop Reordering', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
  });

  describe('Slice 1: reorderPageTabs', () => {
    it('reorders project.pageIds and updates page.order without polluting Undo/Redo history', () => {
      const store = useProjectStore.getState();
      store.createProject('Reorder Test');
      const p1 = useProjectStore.getState().project.pageIds[0];
      const p2 = store.addPage('Page Two');
      const p3 = store.addPage('Page Three');

      expect(useProjectStore.getState().project.pageIds).toEqual([p1, p2, p3]);
      const historyBefore = useProjectStore.temporal.getState().pastStates.length;

      // Drag p3 onto p1 -> [p3, p1, p2]
      useProjectStore.getState().reorderPageTabs(p3, p1);

      const afterFirst = useProjectStore.getState();
      expect(afterFirst.project.pageIds).toEqual([p3, p1, p2]);
      expect(afterFirst.pages[p3].order).toBe(0);
      expect(afterFirst.pages[p1].order).toBe(1);
      expect(afterFirst.pages[p2].order).toBe(2);
      expect(useProjectStore.temporal.getState().pastStates.length).toBe(historyBefore);

      // Drag p3 onto p2 -> [p1, p2, p3]
      useProjectStore.getState().reorderPageTabs(p3, p2);
      expect(useProjectStore.getState().project.pageIds).toEqual([p1, p2, p3]);
    });
  });

  describe('Slice 2: duplicatePage', () => {
    it('clones the page with fresh IDs immediately beside the source tab and remaps parentId, groupId, and edges', () => {
      const store = useProjectStore.getState();
      store.createProject('Duplicate Test');
      const p1 = useProjectStore.getState().project.pageIds[0];
      store.updatePageTitle(p1, 'Architecture');
      const p2 = store.addPage('Notes');

      // Switch back to p1 and populate frame + child + connected node + group
      useProjectStore.getState().setActivePage(p1);
      const frameId = useProjectStore.getState().addNode({
        type: 'frame',
        position: { x: 0, y: 0 },
        data: { label: 'Container', layoutMode: 'manual' },
      });
      const childId = useProjectStore.getState().addNode({
        type: 'shape',
        position: { x: 20, y: 40 },
        parentId: frameId,
        data: { label: 'Child Box', layoutMode: 'manual', groupId: 'grp-1' },
      });
      const targetId = useProjectStore.getState().addNode({
        type: 'shape',
        position: { x: 260, y: 40 },
        data: { label: 'Target Box', layoutMode: 'manual', groupId: 'grp-1' },
      });
      const edgeId = useProjectStore.getState().addEdge({
        source: childId,
        target: targetId,
        data: { routingType: 'smoothstep' },
      });

      const dupId = useProjectStore.getState().duplicatePage(p1);
      expect(dupId).toBeTruthy();

      const after = useProjectStore.getState();
      expect(after.project.pageIds).toEqual([p1, dupId!, p2]);
      expect(after.activePageId).toBe(dupId);
      expect(after.pages[dupId!].title).toBe('Architecture (Copy)');
      expect(after.pages[dupId!].hidden).toBe(false);

      const dupNodeIds = after.pages[dupId!].nodeIds;
      const dupEdgeIds = after.pages[dupId!].edgeIds;
      expect(dupNodeIds).toHaveLength(3);
      expect(dupEdgeIds).toHaveLength(1);

      // Fresh IDs (no overlap with p1)
      for (const nid of dupNodeIds) {
        expect([frameId, childId, targetId]).not.toContain(nid);
      }
      expect(dupEdgeIds[0]).not.toBe(edgeId);

      const dupFrame = dupNodeIds.map((id) => after.nodes[id]).find((n) => n.type === 'frame');
      const dupChild = dupNodeIds.map((id) => after.nodes[id]).find((n) => n.data.label === 'Child Box');
      const dupTarget = dupNodeIds.map((id) => after.nodes[id]).find((n) => n.data.label === 'Target Box');
      expect(dupFrame).toBeDefined();
      expect(dupChild?.parentId).toBe(dupFrame!.id);
      expect(dupChild?.data.groupId).toBeTruthy();
      expect(dupChild?.data.groupId).not.toBe('grp-1');
      expect(dupChild?.data.groupId).toBe(dupTarget?.data.groupId);

      const dupEdge = after.edges[dupEdgeIds[0]];
      expect(dupEdge.source).toBe(dupChild!.id);
      expect(dupEdge.target).toBe(dupTarget!.id);
    });
  });

  describe('Slice 3: Copy & Paste Page across projects (with nodes, edges, and assets)', () => {
    it('serializes a Page with nodes, edges, and IndexedDB assets and pastes it into another project', async () => {
      const testDb = new CreativeNeuroDB();
      await testDb.projects.clear();
      await testDb.assets.clear();

      const store = useProjectStore.getState();
      const sourceProjId = store.createProject('Source Project');
      const sourcePageId = useProjectStore.getState().project.pageIds[0];
      store.updatePageTitle(sourcePageId, 'Design Spec');

      const assetId = 'asset-test-img-1';
      await saveAsset(
        {
          id: assetId,
          projectId: sourceProjId,
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          fileName: 'diagram.png',
          width: 100,
          height: 80,
          createdAt: Date.now(),
        },
        testDb
      );

      const n1 = store.addNode({
        type: 'image',
        position: { x: 10, y: 20 },
        data: { label: 'diagram.png', assetId, layoutMode: 'manual' },
      });
      const n2 = store.addNode({
        type: 'shape',
        position: { x: 200, y: 20 },
        data: { label: 'Review', layoutMode: 'manual' },
      });
      store.addEdge({ source: n1, target: n2, data: { routingType: 'straight' } });

      const json = await serializePageForClipboard(sourcePageId, useProjectStore.getState(), testDb);
      expect(json).toBeTruthy();

      const parsed = parsePageClipboardPayload(json!);
      expect(parsed).not.toBeNull();
      expect(parsed!.page.title).toBe('Design Spec');
      expect(Object.keys(parsed!.nodes)).toHaveLength(2);
      expect(Object.keys(parsed!.edges)).toHaveLength(1);
      expect(parsed!.assets?.[assetId]?.dataUrl).toContain('data:image/png;base64,');

      // Switch to a different project and paste
      const targetProjId = useProjectStore.getState().createProject('Target Project');
      const targetInitialPageId = useProjectStore.getState().project.pageIds[0];

      const pastedPageId = await useProjectStore
        .getState()
        .pastePagePayload(parsed!, { insertAfterPageId: targetInitialPageId, database: testDb });

      expect(pastedPageId).toBeTruthy();
      const afterPaste = useProjectStore.getState();
      expect(afterPaste.project.id).toBe(targetProjId);
      expect(afterPaste.project.pageIds).toEqual([targetInitialPageId, pastedPageId!]);
      expect(afterPaste.activePageId).toBe(pastedPageId);
      expect(afterPaste.pages[pastedPageId!].title).toBe('Design Spec');

      const pastedNodes = afterPaste.pages[pastedPageId!].nodeIds.map((id) => afterPaste.nodes[id]);
      const pastedImage = pastedNodes.find((n) => n.type === 'image');
      expect(pastedImage?.data.assetId).toBeTruthy();
      const restoredAsset = await getAsset(pastedImage!.data.assetId!, openProjectId(), testDb);
      expect(restoredAsset).toBeDefined();
      expect(restoredAsset!.projectId).toBe(targetProjId);
    });
  });

  describe('Slice 4: movePageToProject', () => {
    it('moves a Page (nodes, edges, assets) to another saved project in IndexedDB and enforces the last-page guard', async () => {
      const testDb = new CreativeNeuroDB();
      await testDb.projects.clear();
      await testDb.assets.clear();

      const store = useProjectStore.getState();
      const targetProjId = store.createProject('Destination Project');
      await saveProjectToDb(useProjectStore.getState(), testDb);

      const sourceProjId = store.createProject('Origin Project');
      const p1 = useProjectStore.getState().project.pageIds[0];
      const p2 = store.addPage('Movable Flow');
      const assetId = 'asset-move-1';
      await saveAsset(
        {
          id: assetId,
          projectId: sourceProjId,
          mimeType: 'image/png',
          dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          fileName: 'flow.png',
          createdAt: Date.now(),
        },
        testDb
      );
      const n1 = store.addNode({
        type: 'image',
        position: { x: 40, y: 40 },
        data: { label: 'flow.png', assetId, layoutMode: 'manual' },
      });
      const n2 = store.addNode({
        type: 'shape',
        position: { x: 240, y: 40 },
        data: { label: 'Step B', layoutMode: 'manual' },
      });
      store.addEdge({ source: n1, target: n2, data: { routingType: 'bezier' } });
      await saveProjectToDb(useProjectStore.getState(), testDb);

      const moved = await useProjectStore
        .getState()
        .movePageToProject(p2, targetProjId, testDb);
      expect(moved).toBe(true);

      // Removed from source project
      const afterMove = useProjectStore.getState();
      expect(afterMove.project.pageIds).toEqual([p1]);
      expect(afterMove.pages[p2]).toBeUndefined();
      expect(afterMove.nodes[n1]).toBeUndefined();
      expect(afterMove.activePageId).toBe(p1);

      // Added to target project in DB
      const savedTarget = await testDb.projects.get(targetProjId);
      expect(savedTarget).toBeDefined();
      expect(savedTarget!.pageIds.length).toBe(2);
      const movedPageId = savedTarget!.pageIds[1];
      expect(savedTarget!.pages[movedPageId].title).toBe('Movable Flow');
      expect(savedTarget!.pages[movedPageId].nodeIds).toHaveLength(2);
      expect(savedTarget!.pages[movedPageId].edgeIds).toHaveLength(1);

      const movedImgNode = savedTarget!.pages[movedPageId].nodeIds
        .map((id) => savedTarget!.nodes[id])
        .find((n) => n.type === 'image');
      expect(movedImgNode?.data.assetId).toBeTruthy();
      const movedAsset = await getAsset(movedImgNode!.data.assetId!, openProjectId(), testDb);
      expect(movedAsset?.projectId).toBe(targetProjId);

      // Last-page guard: cannot move the only remaining page p1
      const blocked = await useProjectStore
        .getState()
        .movePageToProject(p1, targetProjId, testDb);
      expect(blocked).toBe(false);
      expect(useProjectStore.getState().project.pageIds).toEqual([p1]);
    });
  });

  describe('Slice 5: PageTabs DnD attributes & Context Menu rendering', () => {
    it('renders draggable="true" on visible Page tabs', () => {
      const store = useProjectStore.getState();
      const firstPageId = store.project.pageIds[0];
      const html = renderToStaticMarkup(React.createElement(PageTabs));
      expect(html).toContain(`data-testid="page-tab-${firstPageId}"`);
      expect(html).toContain('draggable="true"');
    });

    it('renders PageTabContextMenu with Rename, Copy, Paste, Duplicate, Move, and Delete (respecting last-page guard)', () => {
      const commonProps = {
        pageId: 'page-1',
        x: 120,
        y: 48,
        otherProjects: [
          {
            id: 'proj-other',
            name: 'Other Workspace',
            updatedAt: Date.now(),
            pageCount: 1,
          },
        ],
        initialMoveOpen: true,
        onRename: () => {},
        onCopy: () => {},
        onPaste: () => {},
        onDuplicate: () => {},
        onMoveToProject: () => {},
        onDelete: () => {},
        onClose: () => {},
      };

      const multiPageHtml = renderToStaticMarkup(
        React.createElement(PageTabContextMenu, {
          ...commonProps,
          isSingleTotalPage: false,
        })
      );

      expect(multiPageHtml).toContain('data-testid="page-tab-context-menu"');
      expect(multiPageHtml).toContain('data-testid="page-context-rename"');
      expect(multiPageHtml).toContain('data-testid="page-context-copy"');
      expect(multiPageHtml).toContain('data-testid="page-context-paste"');
      expect(multiPageHtml).toContain('data-testid="page-context-duplicate"');
      expect(multiPageHtml).toContain('data-testid="page-context-move"');
      expect(multiPageHtml).toContain('data-testid="page-context-delete"');
      expect(multiPageHtml).toContain('data-testid="page-context-move-to-proj-other"');
      expect(multiPageHtml).not.toMatch(/data-testid="page-context-delete"[^>]*disabled/);

      // Last-page guard disables Delete & Move when isSingleTotalPage is true
      const singlePageHtml = renderToStaticMarkup(
        React.createElement(PageTabContextMenu, {
          ...commonProps,
          isSingleTotalPage: true,
        })
      );
      expect(singlePageHtml).toMatch(/disabled=""[^>]*data-testid="page-context-delete"/);
      expect(singlePageHtml).toMatch(/disabled=""[^>]*data-testid="page-context-move"/);
      expect(singlePageHtml).not.toContain('data-testid="page-context-move-to-proj-other"');
    });
  });
});

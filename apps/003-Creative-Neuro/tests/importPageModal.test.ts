import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useProjectStore } from '../src/store/projectStore.ts';
import { CreativeNeuroDB, getAsset, saveAsset, openProjectId } from '../src/db/index.ts';
import * as exportUtils from '../src/utils/exportUtils.ts';
import { ImportPageModal } from '../src/components/workspace/ImportPageModal.tsx';

describe('Issue #52: Import Page Modal & Selective Page Import', () => {
  beforeEach(() => {
    useProjectStore.getState().resetToSeed();
    useProjectStore.temporal.getState().clear();
    exportUtils.registerExportStore(useProjectStore);
  });

  it('imports only the selected page from a multi-page .neuro.json payload and appends it to the active project', async () => {
    const store = useProjectStore.getState();
    store.createProject('Source Project');
    const sourcePage1 = useProjectStore.getState().project.pageIds[0];
    store.updatePageTitle(sourcePage1, 'Unselected Source Page');
    store.addNode({
      type: 'shape',
      position: { x: 40, y: 40 },
      data: { label: 'Source Page 1 Node', layoutMode: 'manual' },
    });

    const sourcePage2 = store.addPage('Architecture Blueprint');
    const n2a = store.addNode({
      type: 'shape',
      position: { x: 100, y: 120 },
      data: { label: 'Gateway', shapeType: 'rounded', layoutMode: 'manual' },
    });
    const n2b = store.addNode({
      type: 'shape',
      position: { x: 340, y: 120 },
      data: { label: 'Database', shapeType: 'cylinder', layoutMode: 'manual' },
    });
    store.addEdge({
      source: n2a,
      target: n2b,
      label: 'SQL',
    });

    const sourceJson = exportUtils.exportProjectAsJson();
    const parsedPayload = exportUtils.importProjectFromJson(sourceJson);

    // Switch to a different target project
    store.createProject('Target Project');
    const targetInitialPageIds = [...useProjectStore.getState().project.pageIds];
    expect(targetInitialPageIds).toHaveLength(1);

    const importPagesFn = (exportUtils as Record<string, unknown>)
      .importPagesFromPayloadToStore as (
      payload: exportUtils.UnifiedExportPayload,
      selectedPageIds: string[],
      database?: CreativeNeuroDB
    ) => Promise<string[]>;

    expect(typeof importPagesFn).toBe('function');

    const importedIds = await importPagesFn(parsedPayload, [sourcePage2]);
    expect(importedIds).toHaveLength(1);

    const afterState = useProjectStore.getState();
    expect(afterState.project.pageIds).toHaveLength(2);
    expect(afterState.project.pageIds[0]).toBe(targetInitialPageIds[0]);
    expect(afterState.project.pageIds[1]).toBe(importedIds[0]);
    expect(afterState.activePageId).toBe(importedIds[0]);

    const importedPage = afterState.pages[importedIds[0]];
    expect(importedPage).toBeDefined();
    expect(importedPage.title).toBe('Architecture Blueprint');
    expect(importedPage.hidden).not.toBe(true);
    expect(importedPage.nodeIds).toHaveLength(2);
    expect(importedPage.edgeIds).toHaveLength(1);

    const importedLabels = importedPage.nodeIds.map(
      (id) => afterState.nodes[id]?.data.label
    );
    expect(importedLabels).toEqual(['Gateway', 'Database']);
    expect(afterState.edges[importedPage.edgeIds[0]]?.label).toBe('SQL');

    // Unselected page must NOT be imported
    const allTitles = Object.values(afterState.pages).map((p) => p.title);
    expect(allTitles).not.toContain(parsedPayload.pages[sourcePage1].title);
  });

  it('remaps colliding Page/Node/Edge IDs while preserving parentId, edge endpoints, and pageCard targetPageId', async () => {
    const store = useProjectStore.getState();
    store.createProject('Collision Target');
    const existingPageId = useProjectStore.getState().project.pageIds[0];
    const existingNodeId = store.addNode({
      type: 'shape',
      position: { x: 10, y: 10 },
      data: { label: 'Existing Node', layoutMode: 'manual' },
    });

    // Craft an external payload that intentionally collides on pageId and nodeId
    const collidingPayload = exportUtils.importProjectFromJson(
      JSON.stringify({
        version: '1.0.0',
        project: {
          id: 'ext-proj',
          name: 'External Project',
          version: '1.0.0',
          activeBoardId: 'board-1',
          boardIds: ['board-1'],
          activePageId: existingPageId,
          pageIds: [existingPageId, 'ext-page-2'],
          createdAt: 1000,
          updatedAt: 1000,
        },
        boards: {
          'board-1': {
            id: 'board-1',
            projectId: 'ext-proj',
            name: 'Main Board',
            activePageId: existingPageId,
            pageIds: [existingPageId, 'ext-page-2'],
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
        pages: {
          [existingPageId]: {
            id: existingPageId,
            projectId: 'ext-proj',
            boardId: 'board-1',
            title: 'Imported Colliding Page',
            order: 0,
            viewport: { x: 0, y: 0, zoom: 1 },
            nodeIds: [existingNodeId, 'ext-frame-1', 'ext-child-1'],
            edgeIds: ['ext-edge-1'],
            createdAt: 1000,
            updatedAt: 1000,
          },
          'ext-page-2': {
            id: 'ext-page-2',
            projectId: 'ext-proj',
            boardId: 'board-1',
            title: 'Linked Target Page',
            order: 1,
            viewport: { x: 0, y: 0, zoom: 1 },
            nodeIds: [],
            edgeIds: [],
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
        nodes: {
          [existingNodeId]: {
            id: existingNodeId,
            type: 'pageCard',
            position: { x: 50, y: 50 },
            data: { label: 'Link to Page 2', targetPageId: 'ext-page-2', layoutMode: 'manual' },
          },
          'ext-frame-1': {
            id: 'ext-frame-1',
            type: 'frame',
            position: { x: 200, y: 100 },
            width: 300,
            height: 200,
            data: { label: 'Container Frame', title: 'Container Frame' },
          },
          'ext-child-1': {
            id: 'ext-child-1',
            type: 'shape',
            position: { x: 20, y: 40 },
            parentId: 'ext-frame-1',
            data: { label: 'Inside Frame', layoutMode: 'manual' },
          },
        },
        edges: {
          'ext-edge-1': {
            id: 'ext-edge-1',
            source: existingNodeId,
            target: 'ext-child-1',
            label: 'connects',
          },
        },
      })
    );

    const importedIds = await exportUtils.importPagesFromPayloadToStore(
      collidingPayload,
      [existingPageId, 'ext-page-2']
    );
    expect(importedIds).toHaveLength(2);
    const [newPage1Id, newPage2Id] = importedIds;
    expect(newPage1Id).not.toBe(existingPageId);
    expect(newPage2Id).toBe('ext-page-2');

    const after = useProjectStore.getState();
    // Original page and node must remain untouched
    expect(after.pages[existingPageId]).toBeDefined();
    expect(after.nodes[existingNodeId]?.data.label).toBe('Existing Node');

    const importedPage1 = after.pages[newPage1Id];
    expect(importedPage1.nodeIds).toHaveLength(3);
    expect(importedPage1.nodeIds).not.toContain(existingNodeId);

    const remappedNodes = importedPage1.nodeIds.map((id) => after.nodes[id]);
    const pageCardNode = remappedNodes.find((n) => n.type === 'pageCard');
    const frameNode = remappedNodes.find((n) => n.type === 'frame');
    const childNode = remappedNodes.find((n) => n.data.label === 'Inside Frame');

    expect(pageCardNode?.data.targetPageId).toBe(newPage2Id);
    expect(childNode?.parentId).toBe(frameNode?.id);

    const importedEdge = after.edges[importedPage1.edgeIds[0]];
    expect(importedEdge.source).toBe(pageCardNode?.id);
    expect(importedEdge.target).toBe(childNode?.id);
  });

  it('restores embedded image assets into IndexedDB and remaps colliding assetId without overwriting existing assets', async () => {
    const testDb = new CreativeNeuroDB();
    await testDb.assets.clear();

    const store = useProjectStore.getState();
    store.createProject('Asset Target Project');

    const collidingAssetId = 'asset-shared-1';
    const existingBlob = new Blob(['existing-image-bytes'], { type: 'image/png' });
    await saveAsset(
      {
        id: collidingAssetId,
        projectId: useProjectStore.getState().project.id,
        mimeType: 'image/png',
        blob: existingBlob,
        fileName: 'existing.png',
        createdAt: 1000,
      },
      testDb
    );

    const importedDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const payloadWithAsset = exportUtils.importProjectFromJson(
      JSON.stringify({
        version: '1.0.0',
        project: {
          id: 'ext-asset-proj',
          name: 'Asset Source',
          version: '1.0.0',
          activeBoardId: 'board-1',
          boardIds: ['board-1'],
          activePageId: 'p-img',
          pageIds: ['p-img'],
          createdAt: 1000,
          updatedAt: 1000,
        },
        boards: {
          'board-1': {
            id: 'board-1',
            projectId: 'ext-asset-proj',
            name: 'Board',
            activePageId: 'p-img',
            pageIds: ['p-img'],
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
        pages: {
          'p-img': {
            id: 'p-img',
            projectId: 'ext-asset-proj',
            boardId: 'board-1',
            title: 'Image Page',
            order: 0,
            viewport: { x: 0, y: 0, zoom: 1 },
            nodeIds: ['img-node-1'],
            edgeIds: [],
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
        nodes: {
          'img-node-1': {
            id: 'img-node-1',
            type: 'image',
            position: { x: 100, y: 100 },
            data: {
              label: 'Imported Photo',
              assetId: collidingAssetId,
              fileName: 'imported.png',
            },
          },
        },
        edges: {},
        assets: {
          [collidingAssetId]: {
            id: collidingAssetId,
            projectId: 'ext-asset-proj',
            mimeType: 'image/png',
            dataUrl: importedDataUrl,
            fileName: 'imported.png',
            createdAt: 2000,
          },
        },
      })
    );

    const importedIds = await exportUtils.importPagesFromPayloadToStore(
      payloadWithAsset,
      ['p-img'],
      testDb
    );
    expect(importedIds).toHaveLength(1);

    const after = useProjectStore.getState();
    const importedPage = after.pages[importedIds[0]];
    const importedImgNode = after.nodes[importedPage.nodeIds[0]];
    const newAssetId = importedImgNode.data.assetId!;

    expect(newAssetId).toBeDefined();
    expect(newAssetId).not.toBe(collidingAssetId);

    // Existing asset in DB must remain intact
    const originalAsset = await getAsset(collidingAssetId, openProjectId(), testDb);
    expect(originalAsset?.fileName).toBe('existing.png');

    // Newly restored asset must exist in DB under remapped ID and current projectId
    const restoredAsset = await getAsset(newAssetId, openProjectId(), testDb);
    expect(restoredAsset).toBeDefined();
    expect(restoredAsset?.fileName).toBe('imported.png');
    expect(restoredAsset?.projectId).toBe(after.project.id);
  });

  it('renders ImportPageModal with page checkboxes, counts, and confirm button state', () => {
    const store = useProjectStore.getState();
    store.createProject('Modal Preview Project');
    const p1 = useProjectStore.getState().project.pageIds[0];
    store.updatePageTitle(p1, 'Overview Page');
    store.addNode({ type: 'shape', position: { x: 0, y: 0 }, data: { label: 'N1' } });
    const p2 = store.addPage('Details Page');
    const payload = exportUtils.importProjectFromJson(exportUtils.exportProjectAsJson());

    const emptySelectionHtml = renderToStaticMarkup(
      React.createElement(ImportPageModal, {
        isOpen: true,
        isDark: true,
        payload,
        selectedPageIds: [],
        onTogglePage: () => {},
        onToggleAll: () => {},
        onConfirm: () => {},
        onClose: () => {},
      })
    );

    expect(emptySelectionHtml).toContain('Overview Page');
    expect(emptySelectionHtml).toContain('Details Page');
    expect(emptySelectionHtml).toContain('type="checkbox"');
    expect(emptySelectionHtml).toContain('data-testid="import-page-modal"');
    expect(emptySelectionHtml).toMatch(
      /<button[^>]*disabled=""[^>]*data-testid="import-page-confirm-btn"/
    );

    const selectedHtml = renderToStaticMarkup(
      React.createElement(ImportPageModal, {
        isOpen: true,
        isDark: false,
        payload,
        selectedPageIds: [p1, p2],
        onTogglePage: () => {},
        onToggleAll: () => {},
        onConfirm: () => {},
        onClose: () => {},
      })
    );

    expect(selectedHtml).toContain('Import Selected (2)');
    expect(selectedHtml).not.toMatch(
      /<button[^>]*disabled=""[^>]*data-testid="import-page-confirm-btn"/
    );
  });
});

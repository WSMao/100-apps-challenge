import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'client-error-logger',
      configureServer(server) {
        server.middlewares.use('/api/log-error', (req, res) => {
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            console.error('\n🔴 [BROWSER CLIENT ERROR]:', body);
            res.statusCode = 200;
            res.end('ok');
          });
        });
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: [
      'tests/store.test.ts',
      'tests/projectFiles.test.ts',
      'tests/adversarial_store.test.ts',
      'tests/adversarialPersistence.test.ts',
      'tests/assetCleanup.test.ts',
      'tests/projectSummaries.test.ts',
      'tests/projectNormalization.test.ts',
      'tests/deleteCurrentProject.test.ts',
      'tests/saveFailureNotices.test.ts',
      'tests/persistentStorage.test.ts',
      'tests/autoSaveChangeDetection.test.ts',
      'tests/pageHideFlush.test.ts',
      'tests/requirements.test.ts',
      'tests/drafts.test.ts',
      'tests/integration_canvas_lifecycle.test.ts',
      'tests/groupFrameStyleZOrder.test.ts',
      'tests/lineJumpConnector.test.ts',
      'tests/importExport.test.ts',
      'tests/projectRepository.test.ts',
      'tests/projectTabs.test.ts',
      'tests/workspaceNavigation.test.ts',
      'tests/homeFolder.test.ts',
      'tests/recentProjects.test.ts',
      'tests/leaveDraft.test.ts',
      'tests/workspaceRows.test.ts',
      'tests/workspaceRowActions.test.ts',
      'tests/copyImageClipboard.test.ts',
      'tests/observableValue.test.ts',
      'tests/lazySingleton.test.ts',
      'tests/pageLifecycle.test.ts',
      'tests/pageTabContextAndDnd.test.ts',
      'tests/imageAssetResizeDblClick.test.ts',
      'tests/mindmapMode.test.ts',
      'tests/mindmapContainer.test.ts',
      'tests/mindmapMultiTypeNodes.test.ts',
      'tests/mindmapTreeInteractions.test.ts',
      'tests/mindmapMultiRootTheme.test.ts',
      'tests/mindmapSummaryAndBoundary.test.ts',
      'tests/mindmapMermaidSyncStore.test.ts',
      'tests/alignmentGuides.test.ts',
      'tests/shortcutsNudgeAndOptDrag.test.ts',
      'tests/frameNesting.test.ts',
      'tests/textNodeHandles.test.ts',
      'tests/shapeConnectorUx.test.ts',
      'tests/lineShapeObject.test.ts',
      'tests/unifiedTextStyle.test.ts',
      'tests/mindmapShortcutsAndMenu.test.ts',
      'tests/mindmapTextStyle.test.ts',
      'tests/importPageModal.test.ts',
      'tests/imageCaption.test.ts',
      'tests/connectorGeometryPersistence.test.ts',
      'tests/connectorLabels.test.ts',
      'tests/canvasWheelViewport.test.ts',
      'tests/mindmapConnectorParity.test.ts',
      'tests/mindmapNodeHandlesAndIcon.test.ts',
      'tests/diagramContainer.test.ts',
      'tests/diagramDirectEditing.test.ts',
      'tests/diagramFocusAndAutoLayout.test.ts',
      'tests/diagramMermaidScope.test.ts',
      'tests/diagramMermaidPopout.test.ts',
      'tests/interactionParity.test.ts',
      'tests/diagramHostedMindMap.test.ts',
      'tests/diagramInteractionGestures.test.ts',
      'tests/mermaidShortIds.test.ts',
      'tests/mermaidPanelResize.test.ts',
      'tests/diagramFrameContainment.test.ts',
      'tests/frameCreationContainment.test.ts',
      'tests/diagramNodeContextMenu.test.ts',
      'tests/diagramFloatingLayout.test.ts',
      'tests/diagramParity3*.test.ts',
      'tests/fabClearance.test.ts',
      'tests/diagramFrameDirection.test.ts',
      'tests/nodeClipboard.test.ts',
      'tests/nodeClipboardStore.test.ts',
      'tests/nodeClipboardFormats.test.ts',
      'tests/nodeClipboardFollowups.test.ts',
      'tests/externalPaste.test.ts',
      'tests/projectSwitchPersistence.test.ts',
      'tests/mindmapMultiDrag.test.ts',
      'tests/mindmapGroupStructure.test.ts',
      'tests/mindmapAutoLayoutOffDrop.test.ts',
      'tests/pageAutoLayout.test.ts',
    ],
  },
});

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import { aiProxyPlugin } from './server/viteAiProxyPlugin';
import { securityHeadersPlugin } from './server/viteSecurityHeadersPlugin';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    // `/api/ai`: adds GEMINI_API_KEY (server-side only, from .env.local) and forwards to Gemini.
    aiProxyPlugin(),
    // `vite preview` sends the same security headers as production (see server/securityHeaders.ts).
    securityHeadersPlugin(),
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
  // One fixed port, and fail when it is taken: the sign-in is remembered per web address (ADR-0011).
  server: { port: 5173, strictPort: true },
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
      'tests/engineDefaultLabels.test.ts',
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
      'tests/i18n.test.ts',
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
      'tests/canvasTools.test.ts',
      'tests/canvasToolsRead.test.ts',
      'tests/canvasToolsUpdateDelete.test.ts',
      'tests/canvasToolsConnector.test.ts',
      'tests/canvasToolsDiagram.test.ts',
      'tests/canvasToolsMindMap.test.ts',
      'tests/canvasToolsLayout.test.ts',
      'tests/canvasToolsOrganize.test.ts',
      'tests/canvasToolsMindMapExtras.test.ts',
      'tests/canvasToolsDiagramFrame.test.ts',
      'tests/aiProxy.test.ts',
      'tests/aiProxyAuth.test.ts',
      'tests/aiProxyDevServer.test.ts',
      'tests/aiProxyClient.test.ts',
      'tests/aiKeyBuildSafety.test.ts',
      'tests/vercelAiFunction.test.ts',
      'tests/securityHeaders.test.ts',
      'tests/aiChat.test.ts',
      'tests/aiGeminiChatModel.test.ts',
      'tests/aiChatSession.test.ts',
      'tests/aiChatChanges.test.ts',
      'tests/aiChatEndNotice.test.ts',
      'tests/aiChatStopAndErrors.test.ts',
      'tests/aiChatConversation.test.ts',
      'tests/aiChatUndoResponse.test.ts',
      'tests/aiVoiceTranscriber.test.ts',
      'tests/aiVoiceInput.test.ts',
      'tests/aiVoiceMicrophone.test.ts',
      'tests/aiChatSetupCheck.test.ts',
      'tests/canvasToolsManualParity.test.ts',
      'tests/aiChatCreateDrawings.test.ts',
      'tests/aiChatModifyDrawings.test.ts',
      'tests/aiChatBrainstorm.test.ts',
      'tests/aiChatExpandTopic.test.ts',
      'tests/viewportPlacement.test.ts',
      'tests/blockPlacement.test.ts',
      // #292 AI image generation
      'tests/aiImageService.test.ts',
      'tests/aiImageGenerate.test.ts',
      'tests/aiImageErrorNotice.test.ts',
      'tests/aiImageTransparent.test.ts',
      // #288 pending new image
      'tests/aiImagePending.test.ts',
      // #289 edit with AI
      'tests/aiImageEdit.test.ts',
      'tests/aiImageInner.test.ts',
      // #287 chat generates images
      'tests/aiChatGenerateImage.test.ts',
      // #290 chat edits images
      'tests/aiChatEditImage.test.ts',
      // #305 image to Diagram (spec #253)
      'tests/imageRecognition.test.ts',
      'tests/imageToDiagramConvert.test.ts',
      'tests/imageToDiagramFidelity.test.ts', // #306
      'tests/imageConversionJob.test.ts',
      'tests/imageToMindMapConvert.test.ts',
      'tests/conversionFailures.test.ts', // #308
      'tests/imageToGraphicFormats.test.ts',
      'tests/aiChatConvertImage.test.ts',
      'tests/prepareConvertedImagesArgs.test.ts',
      'tests/imageConvertEditablePreview.test.ts', // #310
      // #317 sign-in
      'tests/auth.test.ts',
      'tests/authSupabase.test.ts',
      'tests/devServerPort.test.ts',
    ],
  },
});

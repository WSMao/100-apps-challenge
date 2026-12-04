/**
 * Creative-Neuro Store Subsystem - Diagram Container Slice
 * Path: src/store/slices/diagramSlice.ts
 */

import type { TemporalState } from 'zundo';
import type {
  DiagramDocument,
  DiagramInteractionMode,
  DiagramViewport,
} from '../../types/index.ts';
import {
  computeDiagramViewportForFit,
  createDefaultDiagramDocument,
} from '../../engine/index.ts';
import type { StoreGet, StoreSet } from './types.ts';

export const createDiagramSlice = (
  set: StoreSet,
  _get: StoreGet,
  getTemporal?: () => TemporalState<unknown> | undefined
) => {
  const updateDiagramDocument = (
    diagramId: string,
    updater: (doc: DiagramDocument) => DiagramDocument,
    options?: { recordHistory?: boolean }
  ) => {
    const temporal = getTemporal?.();
    const shouldPause = options?.recordHistory === false;
    const wasTracking = temporal?.isTracking;
    if (shouldPause && wasTracking) {
      temporal?.pause();
    }

    try {
      set((state) => {
        const targetNode = state.nodes[diagramId];
        if (!targetNode || targetNode.type !== 'diagram') return;

        const currentDoc =
          targetNode.data.diagram || createDefaultDiagramDocument();
        const nextDoc = updater(currentDoc);
        if (!nextDoc || nextDoc === currentDoc) return;

        targetNode.data.diagram = nextDoc;

        const page = state.pages[state.activePageId];
        if (page) {
          page.updatedAt = Date.now();
        }
        state.project.updatedAt = Date.now();
      });
    } finally {
      if (shouldPause && wasTracking) {
        temporal?.resume();
      }
    }
  };

  return {
    updateDiagramDocument,

    setDiagramViewport: (diagramId: string, viewport: DiagramViewport) => {
      updateDiagramDocument(
        diagramId,
        (doc) => ({
          ...doc,
          viewport: { ...viewport },
        }),
        { recordHistory: false }
      );
    },

    setDiagramMode: (diagramId: string, mode: DiagramInteractionMode) => {
      updateDiagramDocument(
        diagramId,
        (doc) => ({
          ...doc,
          mode,
        }),
        { recordHistory: false }
      );
    },

    fitDiagramViewport: (
      diagramId: string,
      frameWidth: number,
      frameHeight: number
    ) => {
      updateDiagramDocument(
        diagramId,
        (doc) => ({
          ...doc,
          viewport: computeDiagramViewportForFit(
            doc.nodes,
            frameWidth,
            frameHeight,
            24
          ),
        }),
        { recordHistory: false }
      );
    },
  };
};

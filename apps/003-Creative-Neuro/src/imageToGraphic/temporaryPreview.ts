/**
 * The editable preview's temporary node (#310, spec #253). UI-free.
 * Path: src/imageToGraphic/temporaryPreview.ts
 *
 * The converted Diagram / MindMap is put into the store as a node on no Page, so the real focus editors (which edit
 * through store actions) can work on it. While it exists Undo recording is paused, so edits made in the preview
 * never enter the canvas history; autosave, export, cross-tab sync and duplicate skip it (`utils/temporaryNodes.ts`).
 * - `discard()` (Cancel / Close): the node is deleted and the canvas is exactly as before.
 * - `confirm(imageId)`: the node is deleted, recording resumes, and the edited result replaces the Image through
 *   `confirmImageConversion`: one Undo step. When that is refused (locked), the node comes back with the edits.
 */
import { buildToolCreationPayload } from '../engine/interaction/interactionCreate.ts';
import type { BoundProjectStore } from '../store/projectStore.ts';
import type { NeuroNode } from '../types/index.ts';
import { TEMPORARY_NODE_PREFIX } from '../utils/temporaryNodes.ts';
import { confirmImageConversion, type ConfirmConversionOutcome } from './confirmConversion.ts';
import type { ConversionResult } from './conversionJobs.ts';
import { diagramObjectSize, mindMapObjectSize, withFittedMindMapViewport, withFittedViewport } from './graphicSize.ts';

export interface TemporaryPreview {
  /** Id of the temporary node. */
  readonly id: string;
  readonly kind: ConversionResult['kind'];
  /** The result as edited so far (null once discarded or confirmed). */
  current(): ConversionResult | null;
  /** Deletes the node and resumes Undo recording. Safe to call again. */
  discard(): void;
  /** Replaces the Image by the edited result in one Undo step; on a refusal the preview stays open. */
  confirm(imageId: string): ConfirmConversionOutcome;
}

let counter = 0;

function buildNode(id: string, result: ConversionResult, isDark: boolean): NeuroNode {
  if (result.kind === 'mindmap') {
    const size = mindMapObjectSize(result.document);
    const payload = buildToolCreationPayload('mindmap', { x: 0, y: 0 }, { isDark })!;
    return { ...payload, id, type: 'mindmap', position: { x: 0, y: 0 }, ...size, data: { ...payload.data, mindmap: withFittedMindMapViewport(result.document, size) } } as NeuroNode;
  }
  const size = diagramObjectSize(result.document);
  const document = withFittedViewport(result.document, size);
  const payload = buildToolCreationPayload('diagram', { x: 0, y: 0 }, { isDark })!;
  return {
    ...payload,
    id,
    type: 'diagram',
    position: { x: 0, y: 0 },
    ...size,
    data: { ...payload.data, diagram: document, mermaidCode: document.mermaidCode, diagramOrientation: document.diagramOrientation },
  } as NeuroNode;
}

/** Puts `result` into `store` as a temporary node (Undo recording paused) and returns the handle that ends it. */
export function openTemporaryPreview(store: BoundProjectStore, result: ConversionResult): TemporaryPreview {
  const id = `${TEMPORARY_NODE_PREFIX}${Date.now()}-${++counter}`;
  const isDark = store.getState().themeMode === 'dark';
  const temporal = store.temporal.getState();
  const wasTracking = temporal.isTracking;
  let open = false;

  const insert = (node: NeuroNode) => {
    if (wasTracking) store.temporal.getState().pause();
    store.setState((s) => {
      s.nodes[id] = node;
    });
    open = true;
  };
  /** Deletes the node (and any focus on it), resumes recording, and returns what was removed. */
  const remove = (): NeuroNode | null => {
    const node = store.getState().nodes[id];
    if (!open) return null;
    open = false;
    store.setState((s) => {
      delete s.nodes[id];
      if (s.focusedMindMapId === id) {
        s.focusedMindMapId = null;
        s.focusedMindMapPath = [];
        s.activeMindMapSelection = null;
      }
      if (s.focusedDiagramId === id) s.focusedDiagramId = null;
    });
    if (wasTracking) store.temporal.getState().resume();
    return node ?? null;
  };
  const current = (): ConversionResult | null => {
    const node = store.getState().nodes[id];
    if (!open || !node) return null;
    return result.kind === 'mindmap' ? { ...result, document: node.data.mindmap! } : { ...result, document: node.data.diagram! };
  };

  insert(buildNode(id, result, isDark));
  return {
    id,
    kind: result.kind,
    current,
    discard: () => void remove(),
    confirm: (imageId) => {
      const edited = current();
      const node = edited ? remove() : null;
      if (!edited || !node) return { ok: false, message: 'The preview is closed', locked: false };
      const outcome = confirmImageConversion(store, imageId, edited);
      if (!outcome.ok) {
        insert(node); // refused: the preview stays open with every edit
        return outcome;
      }
      // The title lives on the node, not in the document: carry it over without a second Undo step.
      const { title, label } = node.data;
      const placed = store.getState().nodes[outcome.diagramId];
      if (placed && (placed.data.title !== title || placed.data.label !== label)) {
        if (wasTracking) store.temporal.getState().pause();
        store.setState((s) => {
          const target = s.nodes[outcome.diagramId];
          if (title !== undefined) target.data.title = title;
          if (label !== undefined) target.data.label = label;
        });
        if (wasTracking) store.temporal.getState().resume();
      }
      return outcome;
    },
  };
}

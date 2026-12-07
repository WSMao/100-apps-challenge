/**
 * Diagram Focus viewport parity (ADR-0006): Page and Focus show the same view, like MindMap.
 * Focus only enlarges the frame; on entry the stored viewport is scaled around the frame center so the
 * same world region stays visible, and on exit the Page view is restored exactly.
 */
import type { DiagramDocument, NeuroNode } from '../../types/index.ts';
import { useProjectStore } from '../../store/useProjectStore.ts';
import { resolveMermaidPanelWidth } from './mermaidPanelWidth.ts';

/** Height of the Page Diagram header strip (title bar) that is not part of the viewport. */
export const DIAGRAM_HEADER_HEIGHT = 34;

export interface FrameSize {
  w: number;
  h: number;
}

/** Size of the viewport frame a Diagram has on the Page (header and open Mermaid panel excluded). */
export function diagramPageFrameSize(
  hostNode: NeuroNode,
  doc: Pick<DiagramDocument, 'mermaidPanelOpen' | 'mermaidPanelWidth'>
): FrameSize {
  const W = hostNode.width ?? hostNode.measured?.width ?? 520;
  const H = hostNode.height ?? hostNode.measured?.height ?? 340;
  return {
    w: doc.mermaidPanelOpen ? Math.max(160, W - resolveMermaidPanelWidth(doc)) : W,
    h: Math.max(80, H - DIAGRAM_HEADER_HEIGHT),
  };
}

export interface DiagramFocusViewContext {
  path: string[];
  page: FrameSize;
  focus: FrameSize;
  ratio: number;
}

function rescale(
  vp: { x: number; y: number; zoom: number },
  from: FrameSize,
  to: FrameSize,
  ratio: number
) {
  const zoom = vp.zoom || 1;
  const cx = (from.w / 2 - vp.x) / zoom;
  const cy = (from.h / 2 - vp.y) / zoom;
  const nextZoom = zoom * ratio;
  return { x: to.w / 2 - cx * nextZoom, y: to.h / 2 - cy * nextZoom, zoom: nextZoom };
}

const currentViewport = (path: string[]) => {
  const root = useProjectStore.getState().nodes[path[0]];
  let doc = root?.data?.diagram;
  for (let i = 1; doc && i < path.length; i += 1) {
    doc = doc.nodes.find((n) => n.id === path[i])?.data?.diagram;
  }
  return doc?.viewport ?? { x: 0, y: 0, zoom: 1 };
};

/** Scales the Diagram viewport from the Page frame to the (larger) Focus frame. */
export function enterDiagramFocusView(
  path: string[],
  page: FrameSize,
  focus: FrameSize
): DiagramFocusViewContext {
  const ratio = Math.min(focus.w / page.w, focus.h / page.h);
  const vp = currentViewport(path);
  useProjectStore.getState().setDiagramViewport(path, rescale(vp, page, focus, ratio));
  return { path: [...path], page, focus, ratio };
}

/** Restores the Page view from the Focus view (exact inverse of `enterDiagramFocusView`). */
export function exitDiagramFocusView(ctx: DiagramFocusViewContext): void {
  const vp = currentViewport(ctx.path);
  useProjectStore
    .getState()
    .setDiagramViewport(ctx.path, rescale(vp, ctx.focus, ctx.page, 1 / ctx.ratio));
}

/** Width bounds (px) of the right-side Mermaid panel, which is resized by dragging its left edge. */
export const MERMAID_PANEL_MIN_WIDTH = 240;
export const MERMAID_PANEL_MAX_WIDTH = 720;
export const MERMAID_PANEL_DEFAULT_WIDTH = 280;

export function clampMermaidPanelWidth(width: number): number {
  if (!Number.isFinite(width)) return MERMAID_PANEL_DEFAULT_WIDTH;
  return Math.min(MERMAID_PANEL_MAX_WIDTH, Math.max(MERMAID_PANEL_MIN_WIDTH, Math.round(width)));
}

/** The panel width a Diagram currently uses (stored width, else the given default). */
export function resolveMermaidPanelWidth(
  doc: { mermaidPanelWidth?: number },
  defaultWidth: number = MERMAID_PANEL_DEFAULT_WIDTH
): number {
  return clampMermaidPanelWidth(doc.mermaidPanelWidth ?? defaultWidth);
}

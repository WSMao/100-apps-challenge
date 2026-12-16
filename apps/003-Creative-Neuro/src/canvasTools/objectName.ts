/**
 * Canvas Tools - the one rule for naming an object to the user (Lock refusals, the AI change list)
 * Path: src/canvasTools/objectName.ts
 *
 * The name the canvas itself shows: a Frame's or Diagram's `title` (FrameNode, DiagramContainerBox
 * show `title || label`), else the object's text (`label`). Blank values count as missing.
 */
export function objectName(node: { data?: { label?: unknown; title?: unknown } } | undefined): string | undefined {
  return textOf(node?.data?.title) ?? textOf(node?.data?.label);
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

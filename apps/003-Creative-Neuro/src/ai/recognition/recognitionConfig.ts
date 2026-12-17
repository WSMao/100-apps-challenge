/**
 * Image recognition settings, in one place (spec #253, #305).
 * Path: src/ai/recognition/recognitionConfig.ts
 */
import type { RecognitionTarget } from './types.ts';

/** The Gemini model that reads pictures of flowcharts / mind maps (sent to the AI proxy as `model`). Change it here only. */
export const GEMINI_RECOGNITION_MODEL_ID = 'gemini-3.5-flash';

const COMMON =
  'Read the attached picture and return its structure as JSON that follows the given schema. ' +
  'Copy every piece of text exactly as written in the picture (any language, do not translate). ' +
  'Give each node a short unique id. For each node pick the closest shape: ' +
  'rectangle, rounded (rounded corners), diamond (decision), circle, cylinder (database), hexagon, pill (start/end), subroutine, or other. ' +
  'Positions x, y, w, h are fractions (0 to 1) of the picture width and height. ' +
  'Colors are #rrggbb. Leave out anything you cannot see instead of guessing. ';

const FLOWCHART =
  'The picture should be a flowchart or diagram: boxes (nodes) joined by lines or arrows (edges). ' +
  'For each edge give from, to, its label text if any, and directed=true when an arrowhead points at "to". ' +
  'Boxes drawn around other nodes are groups: list them with their member node ids. ' +
  'direction is the main flow: TB (top to bottom), LR, BT or RL. ';

const MINDMAP =
  'The picture should be a mind map: one central topic with branches. ' +
  'Return every topic as a node; set parentId to the parent topic id (none on the central topic) and order to its place among its siblings (0 first, in reading order). ' +
  'Return no edges. direction is the way the branches grow: LR, RL or TB. ';

/** The instruction text for what the user asked for. */
export function recognitionPrompt(target: RecognitionTarget): string {
  const ask =
    target === 'diagram'
      ? FLOWCHART
      : target === 'mindmap'
        ? MINDMAP
        : 'Decide whether the picture is a flowchart/diagram (kind "diagram") or a mind map (kind "mindmap"), and describe it accordingly. ' +
          FLOWCHART +
          'If it is a mind map instead: ' +
          MINDMAP;
  return `${COMMON}${ask}If the picture is not a flowchart or mind map at all, return kind "unknown" with empty nodes and edges.`;
}

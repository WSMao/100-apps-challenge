/**
 * The JSON Schema the recognizer asks the model to follow, and the defensive parser of its answer
 * (spec #253, #305). One source for #305 (nodes, shapes, edges), #306 (style, groups, positions) and
 * #307 (mind map parent / order): it already holds every field.
 * Path: src/ai/recognition/recognitionSchema.ts
 *
 * Kept flat on purpose (arrays with ids, no recursion): Gemini rejects schemas that nest or branch too much.
 * It is sent as `generationConfig.responseJsonSchema` (standard JSON Schema, lowercase types).
 */
import { SHAPE_TYPES } from '../../canvasTools/tools/createShape.ts';
import {
  UnreadableImageError,
  type ImageRecognition,
  type RecognitionTarget,
  type RecognizedDirection,
  type RecognizedEdge,
  type RecognizedGroup,
  type RecognizedKind,
  type RecognizedLineStyle,
  type RecognizedNode,
  type RecognizedShape,
} from './types.ts';

/** Exactly the outlines a person can pick, plus `other`. */
export const RECOGNITION_SHAPES: readonly RecognizedShape[] = [...SHAPE_TYPES, 'other'];
const DIRECTIONS: readonly RecognizedDirection[] = ['TB', 'LR', 'BT', 'RL'];
const LINE_STYLES: readonly RecognizedLineStyle[] = ['solid', 'dashed', 'dotted'];

const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
const num = (description: string) => ({ type: 'number', description });
const fraction = (description: string) => ({ type: 'number', minimum: 0, maximum: 1, description });
const lineStyle = { type: 'string', enum: [...LINE_STYLES] };

/** The schema for what the user asked for (`kind` only offers what that request may answer). */
export function recognitionSchemaFor(target: RecognitionTarget): Record<string, unknown> {
  const kinds: RecognizedKind[] = target === 'diagram' ? ['diagram', 'unknown'] : target === 'mindmap' ? ['mindmap', 'unknown'] : ['diagram', 'mindmap', 'unknown'];
  return {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: kinds },
      direction: { type: 'string', enum: [...DIRECTIONS] },
      nodes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: str('Short unique id.'),
            text: str('The text in the node, as written.'),
            shape: { type: 'string', enum: [...RECOGNITION_SHAPES] },
            x: fraction('Left edge, fraction of the picture width.'),
            y: fraction('Top edge, fraction of the picture height.'),
            w: fraction('Width, fraction of the picture width.'),
            h: fraction('Height, fraction of the picture height.'),
            fill: str('Fill color, #rrggbb.'),
            textColor: str('Text color, #rrggbb.'),
            borderColor: str('Border color, #rrggbb.'),
            borderWidth: num('Border width in px.'),
            borderStyle: lineStyle,
            groupId: str('Id of the group this node sits in.'),
            parentId: str('Mind map: id of the parent topic.'),
            order: { type: 'integer', description: 'Mind map: place among siblings, 0 first.' },
          },
          required: ['id', 'text', 'shape'],
        },
      },
      edges: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            from: str('Id of the node the line starts at.'),
            to: str('Id of the node the line ends at.'),
            label: str('Text on the line.'),
            directed: { type: 'boolean', description: 'An arrowhead points at "to".' },
            lineStyle,
            color: str('Line color, #rrggbb.'),
            width: num('Line width in px.'),
          },
          required: ['from', 'to', 'directed'],
        },
      },
      groups: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: str('Short unique id.'),
            title: str('Title of the group box.'),
            memberIds: { type: 'array', items: { type: 'string' } },
            parentGroupId: str('Id of the group this group sits in.'),
            x: fraction('Left edge, fraction of the picture width.'),
            y: fraction('Top edge, fraction of the picture height.'),
            w: fraction('Width, fraction of the picture width.'),
            h: fraction('Height, fraction of the picture height.'),
            fill: str('Fill color, #rrggbb.'),
            borderColor: str('Border color, #rrggbb.'),
          },
          required: ['id', 'title', 'memberIds'],
        },
      },
    },
    required: ['kind', 'direction', 'nodes', 'edges'],
  };
}

/** The schema for `auto` (every kind). */
export const RECOGNITION_JSON_SCHEMA = recognitionSchemaFor('auto');

// ---------------------------------------------------------------------------
// Parsing the answer (the model may still get things wrong)
// ---------------------------------------------------------------------------

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value);
const optString = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined);
const optNumber = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const optFraction = (value: unknown): number | undefined => {
  const n = optNumber(value);
  return n === undefined ? undefined : Math.min(1, Math.max(0, n));
};
const optLineStyle = (value: unknown): RecognizedLineStyle | undefined => (LINE_STYLES as readonly unknown[]).includes(value) ? (value as RecognizedLineStyle) : undefined;
const strip = <T extends object>(object: T): T => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined)) as T;

function parseNode(raw: unknown): RecognizedNode | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || typeof raw.text !== 'string') return null;
  const shape = (RECOGNITION_SHAPES as readonly unknown[]).includes(raw.shape) ? (raw.shape as RecognizedShape) : 'other';
  const order = optNumber(raw.order);
  return strip({
    id: raw.id,
    text: raw.text,
    shape,
    x: optFraction(raw.x),
    y: optFraction(raw.y),
    w: optFraction(raw.w),
    h: optFraction(raw.h),
    fill: optString(raw.fill),
    textColor: optString(raw.textColor),
    borderColor: optString(raw.borderColor),
    borderWidth: optNumber(raw.borderWidth),
    borderStyle: optLineStyle(raw.borderStyle),
    groupId: optString(raw.groupId),
    parentId: optString(raw.parentId),
    order: order === undefined ? undefined : Math.max(0, Math.round(order)),
  });
}

function parseEdge(raw: unknown): RecognizedEdge | null {
  if (!isObject(raw) || typeof raw.from !== 'string' || typeof raw.to !== 'string' || !raw.from || !raw.to) return null;
  return strip({
    from: raw.from,
    to: raw.to,
    label: optString(raw.label),
    directed: raw.directed !== false,
    lineStyle: optLineStyle(raw.lineStyle),
    color: optString(raw.color),
    width: optNumber(raw.width),
  });
}

function parseGroup(raw: unknown): RecognizedGroup | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || !Array.isArray(raw.memberIds)) return null;
  return strip({
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : '',
    memberIds: raw.memberIds.filter((m): m is string => typeof m === 'string'),
    parentGroupId: optString(raw.parentGroupId),
    x: optFraction(raw.x),
    y: optFraction(raw.y),
    w: optFraction(raw.w),
    h: optFraction(raw.h),
    fill: optString(raw.fill),
    borderColor: optString(raw.borderColor),
  });
}

/** Reads the model's JSON text; throws `UnreadableImageError` when it is not an object with a `kind` and `nodes`. */
export function parseRecognition(text: string): ImageRecognition {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UnreadableImageError('The recognition answer is not JSON.');
  }
  if (!isObject(raw) || !Array.isArray(raw.nodes)) throw new UnreadableImageError('The recognition answer has no nodes list.');
  const kind: RecognizedKind = raw.kind === 'diagram' || raw.kind === 'mindmap' ? raw.kind : 'unknown';
  const seen = new Set<string>();
  const nodes: RecognizedNode[] = [];
  for (const item of raw.nodes) {
    const node = parseNode(item);
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    nodes.push(node);
  }
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    kind,
    direction: (DIRECTIONS as readonly unknown[]).includes(raw.direction) ? (raw.direction as RecognizedDirection) : 'TB',
    nodes,
    edges: list(raw.edges).map(parseEdge).filter((e): e is RecognizedEdge => e !== null),
    groups: list(raw.groups).map(parseGroup).filter((g): g is RecognizedGroup => g !== null),
  };
}

/**
 * The image recognizer (spec #253, #305): what turns a picture of a flowchart or mind map into structured
 * data. UI-free; nothing here knows about the canvas (see src/imageToGraphic/ for turning it into a Diagram).
 * Path: src/ai/recognition/types.ts
 *
 * The app gets one with `getRecognizer()` (src/ai/aiServices.ts): Gemini through `/api/ai`, or a fake that
 * tests inject. `ImageRecognition` has EVERY field later tickets need (styles #306, Frames #306, relative
 * positions #306, mind map parent/order #307), so they only add converter code.
 */
import type { ToolShapeType } from '../../canvasTools/tools/createShape.ts';

/** The Shape outlines a person can pick by hand, plus `other` (drawn as a rectangle). */
export type RecognizedShape = ToolShapeType | 'other';

export type RecognizedLineStyle = 'solid' | 'dashed' | 'dotted';
export type RecognizedDirection = 'TB' | 'LR' | 'BT' | 'RL';
/** What the picture is. `unknown`: neither a flowchart nor a mind map. */
export type RecognizedKind = 'diagram' | 'mindmap' | 'unknown';
/** What the user asked for; `auto` lets the model decide. */
export type RecognitionTarget = 'diagram' | 'mindmap' | 'auto';

export interface RecognizedNode {
  /** Any string unique in the result; edges, groups and `parentId` refer to it. */
  id: string;
  /** The text in the node, as written (any language). */
  text: string;
  shape: RecognizedShape;
  /** Relative position and size in the picture, each 0..1 (left, top, width, height). #306 */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Style, as CSS colors (`#rrggbb`). #306 */
  fill?: string;
  textColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderStyle?: RecognizedLineStyle;
  /** Id of the group (Frame) this node sits in. #306 */
  groupId?: string;
  /** Mind map: id of the parent topic (absent on the root), and the place among its siblings (0 first). #307 */
  parentId?: string;
  order?: number;
}

export interface RecognizedEdge {
  from: string;
  to: string;
  label?: string;
  /** An arrowhead at `to`. Default true. */
  directed: boolean;
  lineStyle?: RecognizedLineStyle;
  color?: string;
  width?: number;
}

/** A box drawn around other nodes (becomes a Frame). #306 */
export interface RecognizedGroup {
  id: string;
  title: string;
  memberIds: string[];
  /** A group inside another group. */
  parentGroupId?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  fill?: string;
  borderColor?: string;
}

export interface ImageRecognition {
  kind: RecognizedKind;
  direction: RecognizedDirection;
  nodes: RecognizedNode[];
  edges: RecognizedEdge[];
  groups: RecognizedGroup[];
}

export interface RecognitionRequest {
  image: { mimeType: string; base64: string };
  target: RecognitionTarget;
}

export interface RecognitionCallOptions {
  /** Aborting rejects with the platform `AbortError` (check with `isAbortError`). */
  signal?: AbortSignal;
}

export interface ImageRecognizer {
  /** Throws `UnreadableImageError`, `NotADiagramError`, `ImageRefusedError` or `AiProxyError`. */
  recognize(request: RecognitionRequest, options?: RecognitionCallOptions): Promise<ImageRecognition>;
}

/** The answer was not usable structured data (not JSON, cut off, wrong shape). */
export class UnreadableImageError extends Error {
  constructor(message = 'The recognition answer could not be read.') {
    super(message);
    this.name = 'UnreadableImageError';
  }
}

/** The picture is neither a flowchart nor a mind map (or nothing could be found in it). */
export class NotADiagramError extends Error {
  constructor(message = 'The picture is not a flowchart or a mind map.') {
    super(message);
    this.name = 'NotADiagramError';
  }
}

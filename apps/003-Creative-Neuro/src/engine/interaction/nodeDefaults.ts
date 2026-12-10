/**
 * Creative-Neuro Shared Interaction Layer: new-object defaults
 * Path: src/engine/interaction/nodeDefaults.ts
 *
 * The single normalization every newly created object goes through, on the Page (`addNode`) and
 * inside a Diagram (`buildDiagramInnerNode`): default label, colors, border, size, z-order and
 * container documents. Sharing it is what makes a Shape / Text / Image / Line / Frame / Diagram /
 * MindMap created in a Diagram look and behave exactly like the one created on the Page.
 */

import { defaultLabels } from '../defaultLabels.ts';
import type {
  NeuroNodeData,
  NeuroNodeType,
  NeuroNode,
} from '../../types/index.ts';
import { createDefaultDiagramDocument } from '../diagram/diagramDocumentEngine.ts';
import { createDefaultMindMapDocument } from '../mindmap/mindmapDocumentEngine.ts';

export type NewNodeInput = Omit<Partial<NeuroNode>, 'data'> & {
  type?: NeuroNodeType;
  data?: Partial<NeuroNodeData>;
};

export interface ResolvedNewNode {
  type: NeuroNodeType;
  width: number;
  height: number;
  locked: boolean;
  zIndex: number;
  data: NeuroNodeData;
}

export function resolveNewNodeDefaults(input: NewNodeInput, isDark: boolean): ResolvedNewNode {
  const type: NeuroNodeType = input.type || 'shape';
  const isLineType = type === 'line';
  const isTextType = type === 'text';
  const isFrameType = type === 'frame';
  const isImageType = type === 'image';
  const isMindMapType = type === 'mindmap';
  const isDiagramType = type === 'diagram';
  const isLegacyMindMapDiagram = isDiagramType && input.data?.diagramKind === 'mindmap';
  const isLocked = Boolean(input.locked ?? input.data?.locked ?? false);

  const defaultBg =
    isTextType || isImageType || isMindMapType || isDiagramType || isLineType
      ? 'transparent'
      : isFrameType
      ? isDark
        ? 'rgba(15, 23, 42, 0.55)'
        : '#ffffff'
      : '#ffffff';
  const defaultBorder =
    isTextType || isMindMapType || isDiagramType
      ? 'transparent'
      : isFrameType
      ? isDark
        ? '#475569'
        : '#94a3b8'
      : '#94a3b8';

  const names = defaultLabels();
  const data: NeuroNodeData = {
    ...input.data,
    label:
      input.data?.label !== undefined
        ? input.data.label
        : isTextType
        ? names.typeText
        : isFrameType
        ? names.containerFrame
        : isImageType
        ? names.image
        : isMindMapType
        ? names.untitled
        : isLineType
        ? ''
        : names.newNode,
    ...(isMindMapType
      ? {
          title: input.data?.title || input.data?.label || names.untitled,
          mindmap: input.data?.mindmap || createDefaultMindMapDocument({ isDark }),
        }
      : {}),
    ...(isDiagramType && !isLegacyMindMapDiagram
      ? {
          title: input.data?.title || input.data?.label || names.untitledDiagram,
          diagramMode: input.data?.diagramMode ?? 'embedded',
          diagramKind: input.data?.diagramKind ?? 'flowchart',
          diagramOrientation: input.data?.diagramOrientation ?? 'TB',
          continuousLayout: input.data?.continuousLayout ?? false,
          diagram:
            input.data?.diagram ||
            createDefaultDiagramDocument({
              diagramOrientation: input.data?.diagramOrientation ?? 'TB',
              continuousLayout: input.data?.continuousLayout ?? false,
              mermaidCode: input.data?.mermaidCode,
            }),
        }
      : {}),
    ...(isLineType
      ? {
          rotation: input.data?.rotation ?? 0,
          arrowStart: input.data?.arrowStart ?? false,
          arrowEnd: input.data?.arrowEnd ?? false,
          arrowSize: input.data?.arrowSize ?? 10,
        }
      : {}),
    locked: isLocked,
    shapeType:
      input.data?.shapeType ||
      (isTextType || isFrameType || isImageType || isMindMapType || isLineType
        ? undefined
        : 'rounded'),
    backgroundColor: input.data?.backgroundColor || defaultBg,
    borderColor: input.data?.borderColor || defaultBorder,
    borderWidth: isTextType
      ? input.data?.borderWidth ?? 0
      : isLineType
      ? input.data?.borderWidth ?? 2
      : input.data?.borderWidth ?? 1.5,
    color:
      input.data?.color ||
      (isTextType ? undefined : isFrameType && isDark ? '#e2e8f0' : '#0f172a'),
    fontSize: input.data?.fontSize || 14,
    textAlign: input.data?.textAlign || 'center',
  };

  return {
    type,
    width:
      input.width ||
      (isMindMapType || isDiagramType ? 520 : isFrameType ? 360 : isImageType ? 240 : 160),
    height:
      input.height ||
      (isMindMapType || isDiagramType
        ? 340
        : isFrameType
        ? 260
        : isImageType
        ? 180
        : isLineType
        ? 32
        : 60),
    locked: isLocked,
    zIndex: input.zIndex ?? (isFrameType ? 0 : 1),
    data,
  };
}

/** The session-only "Last-Used Tool" fields on the store (shared by the Page and every Diagram). */
export interface LastUsedToolPatch {
  lastCreatedNodeType: NeuroNodeType;
  lastCreatedShapeType?: NonNullable<NeuroNodeData['shapeType']>;
  lastCreatedDiagramKind?: 'flowchart' | 'mindmap';
}

const LAST_USED_TOOL_TYPES = new Set<NeuroNodeType>([
  'shape',
  'line',
  'text',
  'frame',
  'diagram',
  'mindmap',
  'image',
]);

/**
 * What creating `input` (already normalized by `resolveNewNodeDefaults`) records as the Last-Used
 * Tool. Page `addNode` and Diagram `addDiagramInnerNode` apply the same function, so the
 * double-click spawn type is one global value no matter where the object was created.
 * Returns `null` for types that are not tools (e.g. freehand).
 */
export function resolveLastUsedToolPatch(
  input: NewNodeInput,
  resolved: ResolvedNewNode
): LastUsedToolPatch | null {
  if (!LAST_USED_TOOL_TYPES.has(resolved.type)) return null;
  const patch: LastUsedToolPatch = { lastCreatedNodeType: resolved.type };
  if (resolved.type === 'shape') {
    patch.lastCreatedShapeType = resolved.data.shapeType || 'rounded';
  } else if (resolved.type === 'diagram') {
    patch.lastCreatedDiagramKind =
      input.data?.diagramKind ||
      (input.data?.mermaidCode?.trimStart().startsWith('mindmap') ? 'mindmap' : 'flowchart');
  }
  return patch;
}

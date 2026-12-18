/**
 * Creative-Neuro Shared Interaction Layer: object creation payloads
 * Path: src/engine/interaction/interactionCreate.ts
 *
 * A single source of truth for what a newly created object looks like. The Page canvas and every
 * Diagram scope (Editing / Focus) build their Shape, Text, Image, Line, Frame, Diagram and
 * MindMap objects from these payloads, so an object created inside a Diagram is identical to the
 * same object created on the Page.
 */

import { defaultLabels } from '../defaultLabels.ts';
import type {
  NeuroNode,
  NeuroNodeData,
  NeuroNodeType,
  Point,
  ShapeType,
  ToolMode,
} from '../../types/index.ts';
import { createStandaloneDiagramPayload } from '../diagram/diagramDocumentEngine.ts';
import { createMindMapDiagramPayload } from '../mindmap/mindmapEngine.ts';
import { createStandaloneMindMapPayload } from '../mindmap/mindmapDocumentEngine.ts';

export type NodeCreationPayload = Omit<Partial<NeuroNode>, 'data'> & {
  type: NeuroNodeType;
  data: Partial<NeuroNodeData>;
};

export interface CreationContext {
  isDark: boolean;
  shapeType?: ShapeType;
  /** Diagram flavor for the `diagram` tool when it was last used for a mind-map style diagram. */
  diagramKind?: 'flowchart' | 'mindmap';
}

/** Tools that create a canvas object on a single click. */
export const CLICK_TO_CREATE_TOOLS: ReadonlySet<ToolMode> = new Set<ToolMode>([
  'shape',
  'text',
  'line',
  'frame',
  'diagram',
  'mindmap',
  'image',
]);

/** Object created by clicking at `position` (top-left anchored) with a toolbar tool. */
export function buildToolCreationPayload(
  tool: ToolMode,
  position: Point,
  ctx: CreationContext
): NodeCreationPayload | null {
  const { isDark } = ctx;
  switch (tool) {
    case 'mindmap':
      return createStandaloneMindMapPayload(position, isDark) as NodeCreationPayload;
    case 'line':
      return {
        type: 'line',
        position,
        width: 160,
        height: 32,
        locked: false,
        data: {
          label: '',
          locked: false,
          backgroundColor: 'transparent',
          borderColor: isDark ? '#475569' : '#94a3b8',
          borderWidth: 2,
          rotation: 0,
          arrowStart: false,
          arrowEnd: false,
          arrowSize: 10,
        },
      };
    case 'shape': {
      const shapeType = ctx.shapeType || 'rounded';
      return {
        type: 'shape',
        position,
        width: shapeType === 'diamond' ? 150 : 160,
        height: shapeType === 'diamond' ? 90 : 60,
        locked: false,
        data: {
          label: defaultLabels().newNode,
          locked: false,
          shapeType,
          backgroundColor: isDark ? '#1e293b' : '#ffffff',
          borderColor: isDark ? '#475569' : '#cbd5e1',
          borderWidth: 1.5,
          color: isDark ? '#f8fafc' : '#0f172a',
        },
      };
    }
    case 'text':
      return {
        type: 'text',
        position,
        width: 160,
        height: 40,
        locked: false,
        data: {
          label: defaultLabels().textNote,
          locked: false,
          backgroundColor: 'transparent',
          borderColor: 'transparent',
          color: isDark ? '#f8fafc' : '#0f172a',
        },
      };
    case 'frame':
      return {
        type: 'frame',
        position,
        width: 400,
        height: 300,
        locked: false,
        data: {
          label: defaultLabels().newFrame,
          locked: false,
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.55)' : '#ffffff',
          borderColor: isDark ? '#475569' : '#cbd5e1',
        },
      };
    case 'diagram':
      return createStandaloneDiagramPayload(position, isDark) as NodeCreationPayload;
    case 'image':
      return {
        type: 'image',
        position,
        width: 240,
        height: 180,
        locked: false,
        data: { label: defaultLabels().image, locked: false },
      };
    default:
      return null;
  }
}

const SPAWN_TYPES = new Set<string>([
  'shape',
  'text',
  'frame',
  'diagram',
  'mindmap',
  'line',
  'image',
]);

/**
 * Object spawned centered on `centerPos` for the last created object type
 * (double-click on an empty canvas, OP-06).
 */
export function buildLastCreatedTypePayload(
  type: string | undefined,
  centerPos: Point,
  ctx: CreationContext
): NodeCreationPayload {
  const { isDark } = ctx;
  const target = type && SPAWN_TYPES.has(type) ? type : 'shape';
  const at = (w: number, h: number): Point => ({
    x: Math.round(centerPos.x - w / 2),
    y: Math.round(centerPos.y - h / 2),
  });

  if (target === 'text') {
    return {
      type: 'text',
      position: at(200, 60),
      width: 200,
      height: 60,
      locked: false,
      data: {
        label: defaultLabels().textNote,
        locked: false,
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        borderWidth: 0,
        color: isDark ? '#f8fafc' : '#0f172a',
      },
    };
  }
  if (target === 'frame') {
    return {
      type: 'frame',
      position: at(360, 260),
      width: 360,
      height: 260,
      locked: false,
      data: {
        label: defaultLabels().containerGroup,
        title: defaultLabels().containerGroup,
        collapsed: false,
        direction: 'TB',
        locked: false,
      },
    };
  }
  if (target === 'diagram') {
    if (ctx.diagramKind === 'mindmap') {
      return createMindMapDiagramPayload(at(340, 240), isDark) as NodeCreationPayload;
    }
    return createStandaloneDiagramPayload(at(520, 340), isDark) as NodeCreationPayload;
  }
  if (target === 'mindmap') {
    return createStandaloneMindMapPayload(at(520, 340), isDark) as NodeCreationPayload;
  }
  if (target === 'line') {
    return {
      type: 'line',
      position: at(160, 32),
      width: 160,
      height: 32,
      locked: false,
      data: {
        label: '',
        locked: false,
        backgroundColor: 'transparent',
        borderColor: isDark ? '#475569' : '#94a3b8',
        borderWidth: 2,
        rotation: 0,
        arrowStart: false,
        arrowEnd: false,
        arrowSize: 10,
      },
    };
  }
  if (target === 'image') {
    return {
      type: 'image',
      position: at(240, 180),
      width: 240,
      height: 180,
      locked: false,
      data: { label: defaultLabels().image, locked: false },
    };
  }
  const shapeType = ctx.shapeType || 'rounded';
  const w = shapeType === 'diamond' ? 150 : 160;
  const h = shapeType === 'diamond' ? 90 : 60;
  return {
    type: 'shape',
    position: at(w, h),
    width: w,
    height: h,
    locked: false,
    data: {
      label: defaultLabels().newIdea,
      locked: false,
      shapeType,
      backgroundColor: isDark ? '#1e293b' : '#ffffff',
      borderColor: isDark ? '#475569' : '#cbd5e1',
      borderWidth: 1.5,
      color: isDark ? '#f8fafc' : '#0f172a',
    },
  };
}

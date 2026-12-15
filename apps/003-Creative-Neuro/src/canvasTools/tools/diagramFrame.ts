/**
 * Canvas Tools - Frames (Mermaid subgraphs) inside a Diagram and the Diagram's Auto Layout:
 * create / update / delete_diagram_frame, move_to_diagram_frame, auto_layout_diagram
 * Path: src/canvasTools/tools/diagramFrame.ts
 *
 * Built on ../diagramScope.ts: every edit goes through `editDiagram` (Diagram Lock, Reading-mode
 * passthrough, selection kept, Mermaid text synced when its sync is on, so a Frame shows up as a `subgraph`). Each
 * tool uses the same store actions as the manual Diagram controls.
 */
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import type {
  DiagramFloatingLayout,
  DiagramOrientation,
  ElkSpacingPreset,
  NeuroNode,
  NeuroNodeData,
} from '../../types/index.ts';
import { FRAME_CONTENT_PADDING, isNodeDescendantOf, resolveAbsoluteNodePos } from '../../utils/frameContainment.ts';
import type { ProjectState } from '../../store/useProjectStore.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import {
  diagramIdArgument,
  editDiagram,
  requireDiagram,
  requireInnerNode,
  requireUnlockedInnerNode,
  type DiagramOnPage,
} from '../diagramScope.ts';
import { assertFrameAcceptsObject, isLocked } from '../lock.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

const DIRECTIONS = ['TB', 'LR', 'BT', 'RL'] as const satisfies readonly DiagramOrientation[];
const SPACINGS = ['compact', 'normal', 'spacious'] as const satisfies readonly ElkSpacingPreset[];
/** scope → the Diagram's Floating layout setting: are unconnected objects arranged too? */
const SCOPES = { connected: 'leave', all: 'gather' } as const satisfies Record<string, DiagramFloatingLayout>;

/** Where a new Frame goes when the model gives neither a position nor members. */
const DEFAULT_FRAME_POSITION = { x: 40, y: 40 };

/** `id` must be a Frame inside the Diagram. */
function requireFrame(diagram: DiagramOnPage, id: string): NeuroNode {
  const node = requireInnerNode(diagram, id);
  if (node.type !== 'frame') throw new CanvasToolError(`"${id}" is a ${node.type}, not a Frame`);
  return node;
}

/** Rejects duplicates, unknown and locked objects, and objects that would end up inside themselves. */
function checkMembers(
  state: ProjectState,
  diagram: DiagramOnPage,
  ids: string[],
  frameId?: string
): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new CanvasToolError(`"${id}" is listed more than once`);
    seen.add(id);
    requireUnlockedInnerNode(state, diagram, id, 'move');
    if (frameId && isNodeDescendantOf(frameId, id, diagram.nodesById)) {
      throw new CanvasToolError(`"${id}" cannot go into the Frame "${frameId}": the Frame is ${id === frameId ? 'that object' : 'inside it'}`);
    }
  }
}

/** Bounds (Diagram coordinates) of a Frame that encloses `ids` with the manual padding. */
function boundsAround(diagram: DiagramOnPage, ids: string[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const id of ids) {
    const node = diagram.nodesById[id];
    const abs = resolveAbsoluteNodePos(node, diagram.nodesById);
    minX = Math.min(minX, abs.x);
    minY = Math.min(minY, abs.y);
    maxX = Math.max(maxX, abs.x + (node.width ?? 160));
    maxY = Math.max(maxY, abs.y + (node.height ?? 60));
  }
  const { side, top } = FRAME_CONTENT_PADDING;
  return { x: minX - side, y: minY - top, width: maxX - minX + 2 * side, height: maxY - minY + top + side };
}

// ---------------------------------------------------------------------------
// create_diagram_frame
// ---------------------------------------------------------------------------

interface CreateDiagramFrameArgs {
  diagramId: string;
  title?: string;
  memberIds?: string[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  direction?: DiagramOrientation;
  style?: StyleArgs;
  ref?: string;
}

export const createDiagramFrameTool: CanvasTool<CreateDiagramFrameArgs> = {
  definition: {
    name: 'create_diagram_frame',
    description:
      'Create a Frame inside a Diagram (it becomes a subgraph in the Mermaid text) and return its id. ' +
      'Objects listed in memberIds are put into it; without a position or size the Frame is drawn around them. ' +
      'Omitted properties get the same defaults as a Frame created by hand, including the default title in the user\'s interface language. ' +
      'Rejected when the Diagram or a listed object is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        title: { type: 'string', description: 'Title of the Frame (the subgraph title in Mermaid).' },
        memberIds: { type: 'array', items: { type: 'string' }, description: 'Ids of objects inside the Diagram to put into the Frame.' },
        x: { type: 'number', description: 'Left edge in the Diagram\'s own coordinates.' },
        y: { type: 'number', description: 'Top edge in the Diagram\'s own coordinates (y grows downward).' },
        width: { type: 'number', description: 'Width in px. Default: 400, or enough for the members.' },
        height: { type: 'number', description: 'Height in px. Default: 300, or enough for the members.' },
        direction: {
          type: 'string',
          enum: DIRECTIONS,
          description: 'Layout direction inside this Frame; omitted: follows the Diagram. Setting it re-runs the Diagram\'s Auto Layout, as in the manual menu.',
        },
        style: styleSchema,
        ref: refArgument,
      },
      required: ['diagramId'],
    },
  },
  run: ({ store }, args) => {
    const memberIds = args.memberIds ?? [];
    const state = store.getState();
    const diagram = requireDiagram(state, args.diagramId);
    checkMembers(state, diagram, memberIds);
    for (const key of ['width', 'height'] as const) {
      const value = args[key];
      if (value !== undefined && value <= 0) throw new CanvasToolError(`"${key}" must be greater than 0`);
    }

    return editDiagram(store, args.diagramId, (path) => {
      const fitted = memberIds.length > 0 ? boundsAround(diagram, memberIds) : undefined;
      const payload = buildToolCreationPayload(
        'frame',
        { x: args.x ?? fitted?.x ?? DEFAULT_FRAME_POSITION.x, y: args.y ?? fitted?.y ?? DEFAULT_FRAME_POSITION.y },
        { isDark: store.getState().themeMode === 'dark' }
      )!;
      const width = args.width ?? fitted?.width;
      const height = args.height ?? fitted?.height;
      if (width !== undefined) payload.width = width;
      if (height !== undefined) payload.height = height;
      const data: Partial<NeuroNodeData> = { ...payload.data, ...styleToNodeData(args.style) };
      if (args.title !== undefined) {
        data.title = args.title;
        data.label = args.title;
      }
      const id = store.getState().addDiagramInnerNode(path, { ...payload, data });
      if (!id) throw new CanvasToolError(`the Diagram "${args.diagramId}" does not accept a Frame`);

      if (memberIds.length > 0) {
        store.getState().setDiagramInnerNodesFrame(path, memberIds, id);
        const after = requireDiagram(store.getState(), args.diagramId);
        const outside = memberIds.filter((memberId) => after.nodesById[memberId]?.parentId !== id);
        if (outside.length > 0) throw new CanvasToolError(`could not put ${outside.join(', ')} into the new Frame`);
      }
      if (args.direction !== undefined) store.getState().setDiagramFrameDirection(path, id, args.direction);
      return { id };
    });
  },
};

// ---------------------------------------------------------------------------
// update_diagram_frame
// ---------------------------------------------------------------------------

interface UpdateDiagramFrameArgs {
  diagramId: string;
  id: string;
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  direction?: DiagramOrientation | 'inherit';
  folded?: boolean;
  style?: StyleArgs;
  locked?: boolean;
}

export const updateDiagramFrameTool: CanvasTool<UpdateDiagramFrameArgs> = {
  definition: {
    name: 'update_diagram_frame',
    description:
      'Change a Frame inside a Diagram: its title, position, size, layout direction, fold or Style. ' +
      'Moving a Frame moves everything inside it; resizing it takes in objects now inside its outline and lets go of objects now outside, as a manual resize does. ' +
      'Only the given properties change. Rejected when the Frame, a Frame containing it, or the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        id: { type: 'string', description: 'Id of the Frame inside the Diagram.' },
        title: { type: 'string', description: 'New title (the subgraph title in Mermaid).' },
        x: { type: 'number', description: 'New left edge in the Diagram\'s own coordinates.' },
        y: { type: 'number', description: 'New top edge in the Diagram\'s own coordinates (y grows downward).' },
        width: { type: 'number', description: 'New width in px.' },
        height: { type: 'number', description: 'New height in px.' },
        direction: {
          type: 'string',
          enum: [...DIRECTIONS, 'inherit'],
          description: 'Layout direction inside this Frame; inherit follows the Diagram. Re-runs the Diagram\'s Auto Layout, as in the manual menu.',
        },
        folded: { type: 'boolean', description: 'true folds the Frame to its title bar (its contents are hidden); false unfolds it.' },
        style: { ...styleSchema, description: 'Style fields to change. Omitted fields keep their values.' },
        locked: {
          type: 'boolean',
          description: 'true locks the Frame (Lock). Only the user can unlock: a locked Frame and its contents cannot be changed by tools.',
        },
      },
      required: ['diagramId', 'id'],
    },
  },
  run: ({ store }, { diagramId, id, ...args }) => {
    const state = store.getState();
    const diagram = requireDiagram(state, diagramId);
    const frame = requireFrame(diagram, id);
    const onlyMoves = Object.keys(args).every((key) => key === 'x' || key === 'y');
    requireUnlockedInnerNode(state, diagram, id, onlyMoves ? 'move' : 'change');
    for (const key of ['width', 'height'] as const) {
      const value = args[key];
      if (value !== undefined && value <= 0) throw new CanvasToolError(`"${key}" must be greater than 0`);
    }

    editDiagram(store, diagramId, (path) => {
      const data: Partial<NeuroNodeData> = styleToNodeData(args.style);
      if (args.title !== undefined) Object.assign(data, { title: args.title, label: args.title });
      if (Object.keys(data).length > 0) store.getState().updateDiagramInnerNode(path, id, { data });

      if (args.x !== undefined || args.y !== undefined) {
        // Moved like a drag: its contents come along, and it joins or leaves a Frame by where it lands.
        const absolute = resolveAbsoluteNodePos(frame, diagram.nodesById);
        const position = {
          x: frame.position.x + (args.x ?? absolute.x) - absolute.x,
          y: frame.position.y + (args.y ?? absolute.y) - absolute.y,
        };
        store.getState().moveDiagramInnerNodes(path, [{ id, position }]);
      }
      if (args.width !== undefined || args.height !== undefined) {
        const current = requireFrame(requireDiagram(store.getState(), diagramId), id);
        store.getState().resizeDiagramFrame(path, id, {
          x: current.position.x,
          y: current.position.y,
          width: args.width ?? current.width ?? 400,
          height: args.height ?? current.height ?? 300,
        });
      }
      if (args.folded !== undefined && Boolean(frame.data.collapsed) !== args.folded) {
        store.getState().toggleDiagramFrameFold(path, id);
      }
      if (args.direction !== undefined) {
        store.getState().setDiagramFrameDirection(path, id, args.direction === 'inherit' ? undefined : args.direction);
      }
      // Last, so the changes above are not refused by the store's own Lock guard.
      if (args.locked) store.getState().updateDiagramInnerNode(path, id, { locked: true, data: { locked: true } });
    });
    return { id };
  },
};

// ---------------------------------------------------------------------------
// delete_diagram_frame
// ---------------------------------------------------------------------------

export const deleteDiagramFrameTool: CanvasTool<{ diagramId: string; id: string; withContents?: boolean }> = {
  definition: {
    name: 'delete_diagram_frame',
    description:
      'Delete a Frame inside a Diagram (and its subgraph in the Mermaid text). By default the objects inside it stay where they are, ' +
      'as a manual Delete does; withContents: true deletes them too. Connectors attached to deleted objects are deleted. ' +
      'Rejected when the Frame, anything it would delete, a Frame containing it, or the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        id: { type: 'string', description: 'Id of the Frame inside the Diagram.' },
        withContents: { type: 'boolean', description: 'Also delete everything inside the Frame. Default: false.' },
      },
      required: ['diagramId', 'id'],
    },
  },
  run: ({ store }, { diagramId, id, withContents = false }) => {
    const state = store.getState();
    const diagram = requireDiagram(state, diagramId);
    requireFrame(diagram, id);
    const ids = withContents
      ? Object.keys(diagram.nodesById).filter((nodeId) => isNodeDescendantOf(nodeId, id, diagram.nodesById))
      : [id];
    for (const nodeId of ids) requireUnlockedInnerNode(state, diagram, nodeId, 'delete');
    editDiagram(store, diagramId, (path) => store.getState().deleteDiagramSelection(path, { nodeIds: ids, edgeIds: [] }));
    return { deletedIds: ids };
  },
};

// ---------------------------------------------------------------------------
// move_to_diagram_frame
// ---------------------------------------------------------------------------

export const moveToDiagramFrameTool: CanvasTool<{ diagramId: string; ids: string[]; frameId?: string }> = {
  definition: {
    name: 'move_to_diagram_frame',
    description:
      'Put objects inside a Diagram into a Frame (subgraph), or take them out of every Frame when frameId is omitted. ' +
      'Same rules as move_to_frame on the Page: objects already over the Frame stay where they are, the others are moved inside together ' +
      '(keeping their layout) and the Frame grows when needed; objects taken out that would still lie over their Frame are moved beside it. ' +
      'Rejected when an object, the Frame, or the Diagram is locked, the Frame is folded, or a Frame would end up inside itself.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of the objects inside the Diagram to move.' },
        frameId: { type: 'string', description: 'Id of the Frame to put them into. Omit to take them out of every Frame.' },
      },
      required: ['diagramId', 'ids'],
    },
  },
  run: ({ store }, { diagramId, ids, frameId }) => {
    const state = store.getState();
    const diagram = requireDiagram(state, diagramId);
    if (frameId !== undefined) {
      const frame = requireFrame(diagram, frameId);
      if (frame.data.collapsed) throw new CanvasToolError(`the Frame "${frameId}" is folded; unfold it first (update_diagram_frame folded: false)`);
    }
    checkMembers(state, diagram, ids, frameId);
    for (const id of ids) {
      if (frameId !== undefined) assertFrameAcceptsObject({ nodes: diagram.nodesById, id: frameId }, id);
      else if (!diagram.nodesById[id].parentId) throw new CanvasToolError(`"${id}" is not inside a Frame`);
    }
    editDiagram(store, diagramId, (path) => store.getState().setDiagramInnerNodesFrame(path, ids, frameId ?? null));
    return { movedIds: ids, frameId: frameId ?? null };
  },
};

// ---------------------------------------------------------------------------
// auto_layout_diagram
// ---------------------------------------------------------------------------

interface AutoLayoutDiagramArgs {
  diagramId: string;
  direction?: DiagramOrientation;
  spacing?: ElkSpacingPreset;
  scope?: keyof typeof SCOPES;
}

export const autoLayoutDiagramTool: CanvasTool<AutoLayoutDiagramArgs> = {
  definition: {
    name: 'auto_layout_diagram',
    description:
      "Run a Diagram's Auto Layout, the same as the user pressing Auto in the Diagram: its objects and Frames are arranged by their " +
      'Connectors without you computing any coordinates. Given options are saved as the Diagram settings, like changing them in its ' +
      'Auto Layout menu; omitted options keep the Diagram settings. Locked objects stay where they are; the result lists them in keptInPlace. ' +
      'Rejected when the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        direction: {
          type: 'string',
          enum: DIRECTIONS,
          description: 'Flow direction: TB top to bottom, LR left to right, BT bottom to top, RL right to left.',
        },
        spacing: { type: 'string', enum: SPACINGS, description: 'Space between objects.' },
        scope: {
          type: 'string',
          enum: Object.keys(SCOPES),
          description: 'connected: arrange only objects linked by Connectors (and Frames) and leave the others in place; all: also gather unconnected objects.',
        },
      },
      required: ['diagramId'],
    },
  },
  run: ({ store }, { diagramId, direction, spacing, scope }) => {
    editDiagram(store, diagramId, (path) => {
      if (direction !== undefined) store.getState().setDiagramOrientation(path, direction);
      if (spacing !== undefined) store.getState().setDiagramLayoutSpacing(path, spacing);
      if (scope !== undefined) store.getState().setDiagramFloatingLayout(path, SCOPES[scope]);
      store.getState().runDiagramAutoLayout(path);
    });
    const { doc } = requireDiagram(store.getState(), diagramId);
    const keptInPlace = doc.nodes.filter(isLocked).map((node) => ({ id: node.id, reason: 'locked' }));
    return { keptInPlace };
  },
};

/** Every Diagram Frame / Auto Layout tool, in the order they are listed to a model. */
export const diagramFrameTools: readonly CanvasTool[] = [
  createDiagramFrameTool,
  updateDiagramFrameTool,
  deleteDiagramFrameTool,
  moveToDiagramFrameTool,
  autoLayoutDiagramTool,
];

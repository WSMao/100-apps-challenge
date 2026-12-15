/**
 * Canvas Tools - Diagrams: create_diagram and the objects inside a Diagram
 * (create / update / delete_diagram_node, create / update / delete_diagram_connector)
 * Path: src/canvasTools/tools/diagram.ts
 *
 * Inner objects use the Diagram's own coordinates (the same ones `read_canvas` with `diagramId`
 * reports). Every inner edit goes through `editDiagram` (../diagramScope.ts), which applies the
 * Diagram's Lock, keeps the user's selection and follows the Diagram's Mermaid sync toggle
 * (a Diagram made by create_diagram has it on).
 */
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import type { NeuroEdgeData, NeuroNode, NeuroNodeData, ShapeType } from '../../types/index.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import {
  diagramIdArgument,
  editDiagram,
  requireDiagram,
  requireUnlockedInnerConnector,
  requireUnlockedInnerNode,
  resizeInnerFrame,
  type DiagramOnPage,
} from '../diagramScope.ts';
import { isNodeDescendantOf, resolveAbsoluteNodePos } from '../../utils/frameContainment.ts';
import type { ProjectState } from '../../store/useProjectStore.ts';
import { withLogicalGroupMates } from '../logicalGroups.ts';
import { lookProperties, lookToEdgeData, type ConnectorLookArgs } from './connector.ts';
import { SHAPE_TYPES } from './createShape.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

/** Where a new object goes when the model gives no position (same as `create_shape`). */
const DEFAULT_POSITION = { x: 100, y: 100 };

interface CreateDiagramArgs {
  title?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  ref?: string;
}

export const createDiagramTool: CanvasTool<CreateDiagramArgs> = {
  definition: {
    name: 'create_diagram',
    description:
      'Create an empty Diagram (a flowchart container with its own nodes, Connectors and Mermaid text, with Mermaid sync on) on the current Page and return its id. ' +
      'Draw inside it with create_diagram_node and create_diagram_connector. ' +
      'Omitted properties get the same defaults as a Diagram created by hand, including the default title in the user\'s interface language.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title shown on the Diagram.' },
        x: { type: 'number', description: 'Left edge in Page coordinates.' },
        y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward).' },
        width: { type: 'number', description: 'Width in px. Default: 520.' },
        height: { type: 'number', description: 'Height in px. Default: 340.' },
        ref: refArgument,
      },
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const payload = buildToolCreationPayload(
      'diagram',
      { x: args.x ?? DEFAULT_POSITION.x, y: args.y ?? DEFAULT_POSITION.y },
      { isDark: state.themeMode === 'dark' }
    )!;
    if (args.width !== undefined) payload.width = args.width;
    if (args.height !== undefined) payload.height = args.height;
    const data: Partial<NeuroNodeData> = { ...payload.data };
    // Mermaid sync on, so the Mermaid text follows what the AI draws (and later manual edits).
    if (data.diagram) data.diagram = { ...data.diagram, mermaidSyncEnabled: true };
    if (args.title !== undefined) {
      data.title = args.title;
      data.label = args.title;
    }
    const id = state.addNode({ ...payload, data });
    return { id };
  },
};

// ---------------------------------------------------------------------------
// create_diagram_node
// ---------------------------------------------------------------------------

/** Inner object types the node tools create (Frames / subgraphs have their own tool). */
const INNER_NODE_TYPES = ['shape', 'text'] as const;

/** Where a new inner object goes when the model gives no position (same as the store's default). */
const DEFAULT_INNER_POSITION = { x: 40, y: 40 };

interface CreateDiagramNodeArgs {
  diagramId: string;
  type?: (typeof INNER_NODE_TYPES)[number];
  shape?: ShapeType;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  style?: StyleArgs;
  ref?: string;
}

export const createDiagramNodeTool: CanvasTool<CreateDiagramNodeArgs> = {
  definition: {
    name: 'create_diagram_node',
    description:
      'Create a node (a Shape, or a Text) inside a Diagram and return its id. ' +
      'Omitted properties get the same defaults as a node created by hand in a Diagram, including the default text in the user\'s interface language. ' +
      'Rejected when the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        type: { type: 'string', enum: INNER_NODE_TYPES, description: 'shape (a box with text) or text (text only). Default: shape.' },
        shape: { type: 'string', enum: SHAPE_TYPES, description: 'Outline of a Shape. Default: rounded.' },
        text: { type: 'string', description: 'Text shown in the node.' },
        x: { type: 'number', description: 'Left edge in the Diagram\'s own coordinates. Default: 40.' },
        y: { type: 'number', description: 'Top edge in the Diagram\'s own coordinates (y grows downward). Default: 40.' },
        width: { type: 'number', description: 'Width in px. Default: 160 (150 for diamond).' },
        height: { type: 'number', description: 'Height in px. Default: 60 (90 for diamond, 40 for text).' },
        style: styleSchema,
        ref: refArgument,
      },
      required: ['diagramId'],
    },
  },
  run: ({ store }, args) => {
    const type = args.type ?? 'shape';
    if (args.shape !== undefined && type !== 'shape') {
      throw new CanvasToolError('only a Shape has an outline; leave out "shape" for a text node');
    }
    const id = editDiagram(store, args.diagramId, (path) => {
      const state = store.getState();
      const payload = buildToolCreationPayload(
        type,
        { x: args.x ?? DEFAULT_INNER_POSITION.x, y: args.y ?? DEFAULT_INNER_POSITION.y },
        { isDark: state.themeMode === 'dark', shapeType: args.shape }
      )!;
      if (args.width !== undefined) payload.width = args.width;
      if (args.height !== undefined) payload.height = args.height;
      const data: Partial<NeuroNodeData> = { ...payload.data, ...styleToNodeData(args.style) };
      if (args.text !== undefined) data.label = args.text;
      return state.addDiagramInnerNode(path, { ...payload, data });
    });
    if (!id) throw new CanvasToolError(`the Diagram "${args.diagramId}" does not accept a ${type} node`);
    return { id };
  },
};

// ---------------------------------------------------------------------------
// update_diagram_node
// ---------------------------------------------------------------------------

interface UpdateDiagramNodeArgs {
  diagramId: string;
  id: string;
  text?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  shape?: ShapeType;
  style?: StyleArgs;
  locked?: boolean;
}

export const updateDiagramNodeTool: CanvasTool<UpdateDiagramNodeArgs> = {
  definition: {
    name: 'update_diagram_node',
    description:
      'Change an object inside a Diagram by id: its text, position, size, Style or Shape outline. ' +
      'Only the given properties change; everything else keeps its value. ' +
      'Moving an object works like dragging it: the rest of its Logical Group moves along by the same offset. ' +
      'Resizing a Frame takes in objects now inside its outline and lets go of objects now outside, as update_diagram_frame does. ' +
      'Rejected when the object, a Frame containing it, or the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        id: { type: 'string', description: 'Id of the object inside the Diagram.' },
        text: { type: 'string', description: 'New text (the title of a Frame).' },
        x: { type: 'number', description: 'New left edge in the Diagram\'s own coordinates (also for objects inside a Frame).' },
        y: { type: 'number', description: 'New top edge in the Diagram\'s own coordinates (y grows downward).' },
        width: { type: 'number', description: 'New width in px.' },
        height: { type: 'number', description: 'New height in px.' },
        shape: { type: 'string', enum: SHAPE_TYPES, description: 'New outline. Shapes only.' },
        style: { ...styleSchema, description: 'Style fields to change. Omitted fields keep their values.' },
        locked: {
          type: 'boolean',
          description: 'true locks the object (Lock). Only the user can unlock: a locked object cannot be changed by tools.',
        },
      },
      required: ['diagramId', 'id'],
    },
  },
  run: ({ store }, { diagramId, id, ...args }) => {
    const state = store.getState();
    const diagram = requireDiagram(state, diagramId);
    const onlyMoves = Object.keys(args).every((key) => key === 'x' || key === 'y');
    const node = requireUnlockedInnerNode(state, diagram, id, onlyMoves ? 'move' : 'change');
    if (args.shape !== undefined && node.type !== 'shape') {
      throw new CanvasToolError(`only a Shape has an outline; "${id}" is a ${node.type}`);
    }
    for (const key of ['width', 'height'] as const) {
      const value = args[key];
      if (value !== undefined && value <= 0) throw new CanvasToolError(`"${key}" must be greater than 0`);
    }
    const moves = args.x !== undefined || args.y !== undefined ? groupMoves(state, diagram, node, args.x, args.y) : [];

    editDiagram(store, diagramId, (path) => {
      const data: Partial<NeuroNodeData> = styleToNodeData(args.style);
      if (args.text !== undefined) {
        data.label = args.text;
        if (node.type === 'frame') data.title = args.text;
      }
      if (args.shape !== undefined) data.shapeType = args.shape;
      // A Frame is resized as by hand (taking in / letting go of objects), after it is moved.
      const isFrame = node.type === 'frame';
      const size = isFrame ? {} : withoutUndefined({ width: args.width, height: args.height });
      if (Object.keys(data).length > 0 || Object.keys(size).length > 0) {
        store.getState().updateDiagramInnerNode(path, id, { ...size, ...(Object.keys(data).length > 0 ? { data } : {}) });
      }
      // Moved like a drag (with the rest of its Logical Group), so it joins or leaves a Frame by where it lands.
      if (moves.length > 0) store.getState().moveDiagramInnerNodes(path, moves);
      if (isFrame && (args.width !== undefined || args.height !== undefined)) {
        resizeInnerFrame(store, path, id, { width: args.width, height: args.height });
      }
      // Last, so the changes above are not refused by the store's own Lock guard.
      if (args.locked) store.getState().updateDiagramInnerNode(path, id, { locked: true, data: { locked: true } });
    });
    return { id };
  },
};

/**
 * The stored positions for moving `node` to Diagram coordinates x / y, with the rest of its Logical
 * Group moved by the same offset (each checked for Lock), as a drag of the selected group does.
 * A member inside a moved Frame is carried by the Frame and not moved again.
 */
function groupMoves(state: ProjectState, diagram: DiagramOnPage, node: NeuroNode, x?: number, y?: number) {
  const target = storedPosition(diagram, node, x, y);
  const dx = target.x - node.position.x;
  const dy = target.y - node.position.y;
  const ids = withLogicalGroupMates(diagram.nodesById, diagram.doc.nodes.map((n) => n.id), [node.id]);
  for (const id of ids) if (id !== node.id) requireUnlockedInnerNode(state, diagram, id, 'move');
  const carried = (id: string) => ids.some((other) => other !== id && isNodeDescendantOf(id, other, diagram.nodesById));
  return ids
    .filter((id) => id === node.id || !carried(id))
    .map((id) => {
      const { position } = diagram.nodesById[id];
      return { id, position: { x: position.x + dx, y: position.y + dy } };
    });
}

/** The stored position (relative to its Frame, if any) that puts `node` at Diagram coordinates x / y. */
function storedPosition(diagram: DiagramOnPage, node: NeuroNode, x?: number, y?: number) {
  const absolute = resolveAbsoluteNodePos(node, diagram.nodesById);
  return {
    x: node.position.x + (x ?? absolute.x) - absolute.x,
    y: node.position.y + (y ?? absolute.y) - absolute.y,
  };
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---------------------------------------------------------------------------
// delete_diagram_nodes
// ---------------------------------------------------------------------------

export const deleteDiagramNodesTool: CanvasTool<{ diagramId: string; ids: string[] }> = {
  definition: {
    name: 'delete_diagram_nodes',
    description:
      'Delete objects inside a Diagram by id, as a manual Delete does: Connectors attached to them are deleted too, ' +
      'and objects inside a deleted Frame stay where they are. ' +
      'Rejected (nothing is deleted) when an id does not exist or an object, a Frame containing it, or the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of the objects inside the Diagram to delete.' },
      },
      required: ['diagramId', 'ids'],
    },
  },
  run: ({ store }, { diagramId, ids }) => {
    const state = store.getState();
    const diagram = requireDiagram(state, diagramId);
    for (const id of ids) requireUnlockedInnerNode(state, diagram, id, 'delete');
    editDiagram(store, diagramId, (path) => {
      if (ids.length > 0) store.getState().deleteDiagramSelection(path, { nodeIds: [...ids], edgeIds: [] });
    });
    return { deletedIds: ids };
  },
};

// ---------------------------------------------------------------------------
// Connectors inside a Diagram
// ---------------------------------------------------------------------------

/** Throws unless `id` is an object in the Diagram, naming which end of the Connector is wrong. */
function requireEnd(diagram: DiagramOnPage, end: 'source' | 'target', id: string): void {
  if (!diagram.nodesById[id]) {
    throw new CanvasToolError(`${end} object "${id}" does not exist in the Diagram "${diagram.host.id}"`);
  }
}

interface CreateDiagramConnectorArgs extends ConnectorLookArgs {
  diagramId: string;
  sourceId: string;
  targetId: string;
  ref?: string;
}

export const createDiagramConnectorTool: CanvasTool<CreateDiagramConnectorArgs> = {
  definition: {
    name: 'create_diagram_connector',
    description:
      'Create a Connector between two objects inside the same Diagram and return its id. ' +
      'Omitted properties get the same defaults as a Connector drawn by hand in that Diagram. ' +
      'Rejected when the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        sourceId: { type: 'string', description: 'Id of the object inside the Diagram the Connector starts from.' },
        targetId: { type: 'string', description: 'Id of the object inside the Diagram the Connector points to.' },
        ...lookProperties,
        routing: { ...lookProperties.routing, description: 'Line shape: smoothstep (right-angled steps), bezier (curve) or straight. Default: the Diagram\'s Connector routing setting.' } as typeof lookProperties.routing,
        ref: refArgument,
      },
      required: ['diagramId', 'sourceId', 'targetId'],
    },
  },
  run: ({ store }, { diagramId, sourceId, targetId, ref: _ref, ...look }) => {
    const diagram = requireDiagram(store.getState(), diagramId);
    requireEnd(diagram, 'source', sourceId);
    requireEnd(diagram, 'target', targetId);
    const id = editDiagram(store, diagramId, (path) =>
      store.getState().addDiagramInnerEdge(path, {
        source: sourceId,
        target: targetId,
        ...(look.routing ? { type: look.routing } : {}),
        data: lookToEdgeData(look, undefined),
      })
    );
    if (!id) throw new CanvasToolError(`the Diagram "${diagramId}" does not accept a Connector`);
    return { id };
  },
};

interface UpdateDiagramConnectorArgs extends ConnectorLookArgs {
  diagramId: string;
  id: string;
  sourceId?: string;
  targetId?: string;
}

export const updateDiagramConnectorTool: CanvasTool<UpdateDiagramConnectorArgs> = {
  definition: {
    name: 'update_diagram_connector',
    description:
      'Change a Connector inside a Diagram: its ends, line shape, Style, arrows or label. ' +
      'Only the given properties change; everything else keeps its current value. ' +
      'Rejected when the object at either end (or a Frame containing it) or the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        id: { type: 'string', description: 'Id of the Connector inside the Diagram.' },
        sourceId: { type: 'string', description: 'Id of the new object the Connector starts from.' },
        targetId: { type: 'string', description: 'Id of the new object the Connector points to.' },
        ...lookProperties,
      },
      required: ['diagramId', 'id'],
    },
  },
  run: ({ store }, { diagramId, id, sourceId, targetId, ...look }) => {
    const state = store.getState();
    const diagram = requireDiagram(state, diagramId);
    const edge = requireUnlockedInnerConnector(state, diagram, id, 'change');
    if (sourceId !== undefined) requireEnd(diagram, 'source', sourceId);
    if (targetId !== undefined) requireEnd(diagram, 'target', targetId);

    editDiagram(store, diagramId, (path) => {
      const patch: Parameters<typeof state.updateDiagramInnerEdge>[2] = {};
      const data: Partial<NeuroEdgeData> = lookToEdgeData(look, edge.data);
      // New ends: the handles and anchors chosen for the old ends no longer apply (as on the Page).
      if (sourceId !== undefined && sourceId !== edge.source) {
        Object.assign(patch, { source: sourceId, sourceHandle: undefined });
        data.sourceAnchor = undefined;
      }
      if (targetId !== undefined && targetId !== edge.target) {
        Object.assign(patch, { target: targetId, targetHandle: undefined });
        data.targetAnchor = undefined;
      }
      if (look.routing !== undefined) patch.type = look.routing;
      if (Object.keys(data).length > 0) patch.data = data;
      if (Object.keys(patch).length > 0) store.getState().updateDiagramInnerEdge(path, id, patch);
    });
    return { id };
  },
};

export const deleteDiagramConnectorTool: CanvasTool<{ diagramId: string; id: string }> = {
  definition: {
    name: 'delete_diagram_connector',
    description:
      'Delete a Connector inside a Diagram. The objects at its ends stay. ' +
      'Rejected when the object at either end (or a Frame containing it) or the Diagram is locked.',
    parameters: {
      type: 'object',
      properties: {
        diagramId: diagramIdArgument,
        id: { type: 'string', description: 'Id of the Connector inside the Diagram.' },
      },
      required: ['diagramId', 'id'],
    },
  },
  run: ({ store }, { diagramId, id }) => {
    const state = store.getState();
    requireUnlockedInnerConnector(state, requireDiagram(state, diagramId), id, 'delete');
    editDiagram(store, diagramId, (path) => store.getState().deleteDiagramSelection(path, { nodeIds: [], edgeIds: [id] }));
    return { id };
  },
};

/** Every Diagram tool, in the order they are listed to a model. */
export const diagramTools: readonly CanvasTool[] = [
  createDiagramTool,
  createDiagramNodeTool,
  updateDiagramNodeTool,
  deleteDiagramNodesTool,
  createDiagramConnectorTool,
  updateDiagramConnectorTool,
  deleteDiagramConnectorTool,
];

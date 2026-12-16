/**
 * Canvas Tools - Connectors on the current Page: create_connector, update_connector, delete_connector
 * Path: src/canvasTools/tools/connector.ts
 */
import type { EdgeRoutingType, NeuroEdgeData } from '../../types/index.ts';
import type { ProjectState } from '../../store/useProjectStore.ts';
import { findOptimalHandlePair } from '../../store/slices/graphSlice.ts';
import { pageDefaultRouting } from '../../store/slices/pageLayout.ts';
import type { ToolObjectSchema, ToolSchema } from '../schema.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import { assertConnectorUnlocked } from '../lock.ts';

type End = 'source' | 'target';

/** Throws unless `id` is an object on the current Page, naming which end of the Connector is wrong. */
function requireEndpoint(state: ProjectState, end: End, id: string): void {
  const page = state.pages[state.activePageId];
  if (!state.nodes[id] || !page?.nodeIds.includes(id)) {
    throw new CanvasToolError(`${end} object "${id}" does not exist on the current Page`);
  }
}

/** Returns the Connector `id` on the current Page, or throws. */
function requireConnector(state: ProjectState, id: string) {
  const page = state.pages[state.activePageId];
  const edge = state.edges[id];
  if (!edge || !page?.edgeIds.includes(id)) {
    throw new CanvasToolError(`Connector "${id}" does not exist on the current Page`);
  }
  return edge;
}

/** The handles the Connector tool picks for two objects (closest pair of sides). */
function handlesBetween(state: ProjectState, sourceId: string, targetId: string) {
  return findOptimalHandlePair(state.nodes[sourceId], state.nodes[targetId]);
}

// ---------------------------------------------------------------------------
// Arguments shared by create and update (also used by the Diagram Connector tools)
// ---------------------------------------------------------------------------

interface ConnectorStyleArgs {
  color?: string;
  width?: number;
  lineStyle?: NonNullable<NeuroEdgeData['lineStyle']>;
}

export interface ConnectorLookArgs {
  routing?: EdgeRoutingType;
  style?: ConnectorStyleArgs;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  label?: string;
}

const ROUTINGS = ['smoothstep', 'bezier', 'straight'] as const satisfies readonly EdgeRoutingType[];

const connectorStyleSchema: ToolObjectSchema = {
  type: 'object',
  description: 'Style of the line. Omitted fields keep their current value (or the default).',
  properties: {
    color: { type: 'string', description: 'Line color as a CSS color, e.g. #64748b.' },
    width: { type: 'number', description: 'Line width in px. Default: 1.5.' },
    lineStyle: { type: 'string', enum: ['solid', 'dashed', 'dotted'] },
  },
};

export const lookProperties: Record<string, ToolSchema> = {
  routing: {
    type: 'string',
    enum: ROUTINGS,
    description:
      'Line shape: smoothstep (right-angled steps), bezier (curve) or straight. Default: the current Page\'s Connector routing setting.',
  },
  style: connectorStyleSchema,
  arrowStart: { type: 'boolean', description: 'Arrowhead at the source end. Default: false.' },
  arrowEnd: { type: 'boolean', description: 'Arrowhead at the target end. Default: true.' },
  label: { type: 'string', description: 'Text shown on the line. An empty string removes the label.' },
};

/** The `data` fields that `look` sets; fields not given are left out so the existing value stays. */
export function lookToEdgeData(look: ConnectorLookArgs, current: NeuroEdgeData | undefined): Partial<NeuroEdgeData> {
  const data: Partial<NeuroEdgeData> = {};
  if (look.routing !== undefined) data.routingType = look.routing;
  if (look.style?.color !== undefined) data.color = look.style.color;
  if (look.style?.width !== undefined) data.strokeWidth = look.style.width;
  if (look.style?.lineStyle !== undefined) data.lineStyle = look.style.lineStyle;
  if (look.arrowStart !== undefined) data.arrowStart = look.arrowStart;
  if (look.arrowEnd !== undefined) data.arrowEnd = look.arrowEnd;
  if (look.label !== undefined) {
    // Same as committing the label editor on the canvas.
    const text = look.label.trim();
    data.label = text || undefined;
    if (text && typeof current?.labelT !== 'number') data.labelT = 0.5;
    if (text && !current?.labelPlacement) data.labelPlacement = 'on-line';
  }
  return data;
}

// ---------------------------------------------------------------------------
// create_connector
// ---------------------------------------------------------------------------

interface CreateConnectorArgs extends ConnectorLookArgs {
  sourceId: string;
  targetId: string;
  ref?: string;
}

export const createConnectorTool: CanvasTool<CreateConnectorArgs> = {
  definition: {
    name: 'create_connector',
    description:
      'Create a Connector (a line between two objects) on the current Page and return its id. ' +
      'Omitted properties get the same defaults as a Connector drawn by hand.',
    parameters: {
      type: 'object',
      properties: {
        sourceId: { type: 'string', description: 'Id of the object the Connector starts from.' },
        targetId: { type: 'string', description: 'Id of the object the Connector points to.' },
        ...lookProperties,
        ref: refArgument,
      },
      required: ['sourceId', 'targetId'],
    },
  },
  run: ({ store }, { sourceId, targetId, ref: _ref, ...look }) => {
    const state = store.getState();
    requireEndpoint(state, 'source', sourceId);
    requireEndpoint(state, 'target', targetId);
    // What the Connector tool does on two clicks, plus the given look.
    const routing = look.routing ?? pageDefaultRouting(state);
    const id = state.addEdge({
      source: sourceId,
      target: targetId,
      ...handlesBetween(state, sourceId, targetId),
      type: routing,
      data: { routingType: routing, ...lookToEdgeData(look, undefined) },
    });
    return { id };
  },
};

// ---------------------------------------------------------------------------
// update_connector
// ---------------------------------------------------------------------------

interface UpdateConnectorArgs extends ConnectorLookArgs {
  id: string;
  sourceId?: string;
  targetId?: string;
}

export const updateConnectorTool: CanvasTool<UpdateConnectorArgs> = {
  definition: {
    name: 'update_connector',
    description:
      'Change a Connector on the current Page: its ends, line shape, Style, arrows or label. ' +
      'Only the given properties change; everything else keeps its current value. ' +
      'Rejected when the object at either end (or a Frame containing it) is locked.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id of the Connector to change.' },
        sourceId: { type: 'string', description: 'Id of the new object the Connector starts from.' },
        targetId: { type: 'string', description: 'Id of the new object the Connector points to.' },
        ...lookProperties,
      },
      required: ['id'],
    },
  },
  run: ({ store }, { id, sourceId, targetId, ...look }) => {
    const state = store.getState();
    const edge = requireConnector(state, id);
    assertConnectorUnlocked('change', edge, state.nodes);
    if (sourceId !== undefined) requireEndpoint(state, 'source', sourceId);
    if (targetId !== undefined) requireEndpoint(state, 'target', targetId);

    const source = sourceId ?? edge.source;
    const target = targetId ?? edge.target;
    if (source !== edge.source || target !== edge.target) {
      state.reconnectEdge(id, { source, target, ...handlesBetween(state, source, target) });
    }
    const data = lookToEdgeData(look, edge.data);
    if (Object.keys(data).length > 0) store.getState().updateEdgeData(id, data);
    return { id };
  },
};

// ---------------------------------------------------------------------------
// delete_connector
// ---------------------------------------------------------------------------

export const deleteConnectorTool: CanvasTool<{ id: string }> = {
  definition: {
    name: 'delete_connector',
    description:
      'Delete a Connector from the current Page. The objects at its ends stay. ' +
      'Rejected when the object at either end (or a Frame containing it) is locked.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Id of the Connector to delete.' } },
      required: ['id'],
    },
  },
  run: ({ store }, { id }) => {
    const state = store.getState();
    assertConnectorUnlocked('delete', requireConnector(state, id), state.nodes);
    state.deleteEdges([id]);
    return { id };
  },
};

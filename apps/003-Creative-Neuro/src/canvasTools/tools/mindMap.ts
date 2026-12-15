/**
 * Canvas Tools - MindMap: create_mindmap, add_mindmap_children, add_mindmap_sibling,
 * update_mindmap_node, delete_mindmap_nodes
 * Path: src/canvasTools/tools/mindMap.ts
 *
 * Every change goes through the MindMap store actions, so new topics get the same Theme, default
 * labels and MindMap Auto Layout as topics added by hand. Lookups and the Lock check live in
 * ../mindMap.ts.
 */
import type { NeuroNodeData } from '../../types/index.ts';
import { buildToolCreationPayload } from '../../engine/interaction/interactionCreate.ts';
import { createDefaultMindMapDocument } from '../../engine/mindmap/mindmapDocumentEngine.ts';
import { defaultLabels } from '../../engine/defaultLabels.ts';
import type { ToolObjectSchema } from '../schema.ts';
import { CanvasToolError, type CanvasTool, type CanvasToolStore } from '../types.ts';
import { refArgument } from '../refs.ts';
import {
  parentTopicId,
  requireMindMap,
  requireTopic,
  requireUnlockedTopic,
  subtreeIds,
} from '../mindMap.ts';
import { styleSchema, styleToNodeData, type StyleArgs } from './style.ts';

interface CreateMindMapArgs {
  x?: number;
  y?: number;
  text?: string;
  title?: string;
  ref?: string;
}

/** Where a MindMap goes when the model gives no position (same as create_shape). */
const DEFAULT_POSITION = { x: 100, y: 100 };

export const createMindMapTool: CanvasTool<CreateMindMapArgs> = {
  definition: {
    name: 'create_mindmap',
    description:
      'Create a MindMap on the current Page with one central topic and return its id and the central topic\'s id (rootId). ' +
      'Add topics under it with add_mindmap_children. Omitted properties get the same defaults as a MindMap created by hand.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Left edge in Page coordinates.' },
        y: { type: 'number', description: 'Top edge in Page coordinates (y grows downward).' },
        text: { type: 'string', description: 'Text of the central topic.' },
        title: { type: 'string', description: 'Title of the MindMap object itself.' },
        ref: refArgument,
      },
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const payload = buildToolCreationPayload(
      'mindmap',
      { x: args.x ?? DEFAULT_POSITION.x, y: args.y ?? DEFAULT_POSITION.y },
      { isDark: state.themeMode === 'dark' }
    )!;
    const data: Partial<NeuroNodeData> = { ...payload.data };
    // The central topic's text is baked into the new document (and its Mermaid code) the way the
    // engine names it, rather than renamed afterwards.
    if (args.text !== undefined) {
      data.mindmap = createDefaultMindMapDocument({ isDark: state.themeMode === 'dark', initialLabel: args.text });
    }
    if (args.title !== undefined) {
      data.title = args.title;
      data.label = args.title;
    }
    const rootId = data.mindmap!.mainRootId!;
    const id = state.addNode({ ...payload, data });
    return { id, rootId };
  },
};

/** One new topic and the topics to add below it. */
export interface TopicInput {
  text?: string;
  children?: TopicInput[];
}

/** One created topic and the topics created below it, in the order given. */
export interface CreatedTopic {
  id: string;
  children?: CreatedTopic[];
}

/**
 * How many levels one add_mindmap_children call can nest. The parameter schema cannot refer to
 * itself, so the nesting is written out this many times.
 */
export const MAX_SUBTREE_DEPTH = 6;

export function topicSchema(levels: number): ToolObjectSchema {
  const schema: ToolObjectSchema = {
    type: 'object',
    properties: {
      text: { type: 'string', description: 'Text of the topic. Default: the same text as a topic added by hand.' },
    },
  };
  if (levels > 1) {
    schema.properties.children = {
      type: 'array',
      items: topicSchema(levels - 1),
      description: 'Topics below this one, in order.',
    };
  }
  return schema;
}

/**
 * Adds `topics` (and everything nested in them) below `parentId`, in order, depth first, through
 * the same store action as adding a topic by hand. The caller checks the MindMap and the parent.
 */
export function addTopicTree(
  store: CanvasToolStore,
  path: string[],
  parentId: string,
  topics: readonly TopicInput[]
): CreatedTopic[] {
  return topics.map((topic) => {
    const id = store.getState().addMindMapChild(path, parentId, { label: topic.text });
    if (!id) throw new CanvasToolError(`could not add a topic under "${parentId}"`);
    if (!topic.children?.length) return { id };
    return { id, children: addTopicTree(store, path, id, topic.children) };
  });
}

const flattenIds = (topics: readonly CreatedTopic[]): string[] =>
  topics.flatMap((topic) => [topic.id, ...flattenIds(topic.children ?? [])]);

interface AddMindMapChildrenArgs {
  mindmapId: string;
  parentId?: string;
  children: TopicInput[];
}

export const addMindMapChildrenTool: CanvasTool<AddMindMapChildrenArgs> = {
  definition: {
    name: 'add_mindmap_children',
    description:
      'Add topics below a topic of a MindMap. Each topic may carry its own children, so a whole subtree ' +
      `(up to ${MAX_SUBTREE_DEPTH} levels) is added in one call, after the parent's existing children. The MindMap is laid ` +
      'out as when topics are added by hand. Returns every new id: `ids` in the order the topics appear in the ' +
      'arguments, and `children` with the same nesting as the arguments. Rejected when the parent topic does not ' +
      'exist or the MindMap is locked.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        parentId: { type: 'string', description: 'Id of the topic to add below. Default: the central topic.' },
        children: {
          type: 'array',
          items: topicSchema(MAX_SUBTREE_DEPTH),
          description: 'The topics to add, in order.',
        },
      },
      required: ['mindmapId', 'children'],
    },
  },
  run: ({ store }, args) => {
    const mindMap = requireMindMap(store.getState(), args.mindmapId, 'change');
    const parentId = args.parentId ?? mindMap.doc.mainRootId;
    if (!parentId) throw new CanvasToolError(`MindMap "${args.mindmapId}" has no central topic; give parentId`);
    requireTopic(mindMap, parentId);
    if (args.children.length === 0) throw new CanvasToolError('"children" must list at least one topic');
    const children = addTopicTree(store, mindMap.path, parentId, args.children);
    return { ids: flattenIds(children), children };
  },
};

interface AddMindMapSiblingArgs {
  mindmapId: string;
  nodeId: string;
  text?: string;
  ref?: string;
}

export const addMindMapSiblingTool: CanvasTool<AddMindMapSiblingArgs> = {
  definition: {
    name: 'add_mindmap_sibling',
    description:
      'Add a topic right after a topic of a MindMap, under the same parent, and return its id. ' +
      'The central topic has no siblings: use add_mindmap_children for it. Rejected when the topic does not exist or the MindMap is locked.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        nodeId: { type: 'string', description: 'Id of the topic the new one goes after.' },
        text: { type: 'string', description: 'Text of the new topic. Default: the same text as a topic added by hand.' },
        ref: refArgument,
      },
      required: ['mindmapId', 'nodeId'],
    },
  },
  run: ({ store }, args) => {
    const mindMap = requireMindMap(store.getState(), args.mindmapId, 'change');
    requireTopic(mindMap, args.nodeId);
    if (!parentTopicId(mindMap, args.nodeId)) {
      throw new CanvasToolError(
        `topic "${args.nodeId}" has no parent topic, so it has no siblings; use add_mindmap_children to add below it`
      );
    }
    const id = store.getState().addMindMapSibling(mindMap.path, args.nodeId, args.text);
    if (!id) throw new CanvasToolError(`could not add a topic after "${args.nodeId}"`);
    return { id };
  },
};

interface UpdateMindMapNodeArgs {
  mindmapId: string;
  nodeId: string;
  text?: string;
  style?: StyleArgs;
  locked?: boolean;
}

export const updateMindMapNodeTool: CanvasTool<UpdateMindMapNodeArgs> = {
  definition: {
    name: 'update_mindmap_node',
    description:
      'Change a topic of a MindMap: its text or Style, or lock it. Only the given properties change. ' +
      'Rejected when the topic does not exist, or the topic or the MindMap is locked.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        nodeId: { type: 'string', description: 'Id of the topic to change.' },
        text: { type: 'string', description: 'New text of the topic.' },
        style: { ...styleSchema, description: 'Style fields to change. Omitted fields keep their values.' },
        locked: {
          type: 'boolean',
          description: 'true locks the topic (Lock). Only the user can unlock: a locked topic cannot be changed by tools.',
        },
      },
      required: ['mindmapId', 'nodeId'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const mindMap = requireMindMap(state, args.mindmapId);
    requireUnlockedTopic(state, mindMap, args.nodeId, 'change');

    const data: Partial<NeuroNodeData> = styleToNodeData(args.style);
    // An empty text becomes the default name, as when the user clears a topic's text by hand.
    if (args.text !== undefined) data.label = args.text.trim() || defaultLabels().untitled;
    if (args.locked) data.locked = true;
    if (Object.keys(data).length > 0) {
      state.updateMindMapInnerNode(mindMap.path, args.nodeId, args.locked ? { locked: true, data } : { data });
    }
    return { id: args.nodeId };
  },
};

interface DeleteMindMapNodesArgs {
  mindmapId: string;
  nodeIds: string[];
}

export const deleteMindMapNodesTool: CanvasTool<DeleteMindMapNodesArgs> = {
  definition: {
    name: 'delete_mindmap_nodes',
    description:
      'Delete topics of a MindMap, each with every topic below it, as a manual Delete does. ' +
      'The central topic cannot be deleted (delete the whole MindMap with delete_objects instead). ' +
      'Rejected (nothing is deleted) when a topic does not exist, or a deleted topic or the MindMap is locked. ' +
      'Returns the ids of every deleted topic.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        nodeIds: { type: 'array', items: { type: 'string' }, description: 'Ids of the topics to delete.' },
      },
      required: ['mindmapId', 'nodeIds'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const mindMap = requireMindMap(state, args.mindmapId);
    const deleted = new Set<string>();
    for (const nodeId of args.nodeIds) {
      requireTopic(mindMap, nodeId);
      if (nodeId === mindMap.doc.mainRootId) {
        throw new CanvasToolError(
          `"${nodeId}" is the central topic of MindMap "${args.mindmapId}" and cannot be deleted; delete the MindMap with delete_objects instead`
        );
      }
      for (const id of subtreeIds(mindMap, nodeId)) {
        requireUnlockedTopic(state, mindMap, id, 'delete');
        deleted.add(id);
      }
    }
    state.deleteMindMapSelection(mindMap.path, { nodeIds: [...args.nodeIds], deleteSubtree: true });
    return { deletedIds: [...deleted] };
  },
};

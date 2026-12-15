/**
 * Canvas Tools - MindMap structure beyond the topic tree: add_mindmap_floating_node,
 * add_mindmap_summary, add_mindmap_boundary
 * Path: src/canvasTools/tools/mindMapStructure.ts
 *
 * Floating Nodes are changed and deleted with update_mindmap_node / delete_mindmap_nodes like any
 * other topic (./mindMap.ts). Everything goes through the MindMap store actions, as when added by
 * hand.
 */
import type { CanvasTool } from '../types.ts';
import { CanvasToolError } from '../types.ts';
import { refArgument } from '../refs.ts';
import type { ProjectState } from '../../store/useProjectStore.ts';
import {
  parentTopicId,
  requireMindMap,
  requireTopic,
  requireUnlockedTopic,
  type PageMindMap,
} from '../mindMap.ts';
import { addTopicTree, MAX_SUBTREE_DEPTH, topicSchema, type CreatedTopic, type TopicInput } from './mindMap.ts';

/** Gap between the MindMap's content and a new Floating Node placed below it. */
const FLOATING_GAP = 60;

/** Below everything visible in the MindMap, lined up with its left edge. */
function floatingPosition(mindMap: PageMindMap): { x: number; y: number } {
  const visible = mindMap.doc.nodes.filter((node) => !node.hidden);
  if (visible.length === 0) return { x: 0, y: 0 };
  const left = Math.min(...visible.map((node) => node.position.x));
  const bottom = Math.max(...visible.map((node) => node.position.y + (node.height ?? 48)));
  return { x: Math.round(left), y: Math.round(bottom + FLOATING_GAP) };
}

const flattenIds = (topics: readonly CreatedTopic[]): string[] =>
  topics.flatMap((topic) => [topic.id, ...flattenIds(topic.children ?? [])]);

interface AddFloatingNodeArgs {
  mindmapId: string;
  text?: string;
  children?: TopicInput[];
  ref?: string;
}

export const addMindMapFloatingNodeTool: CanvasTool<AddFloatingNodeArgs> = {
  definition: {
    name: 'add_mindmap_floating_node',
    description:
      'Add a Floating Node to a MindMap: a topic of its own, not attached to the central topic, placed below the ' +
      'MindMap\'s content. It may carry children (a nested subtree, as in add_mindmap_children). Returns its id, ' +
      'plus `ids` of every new topic below it in argument order and `children` with the same nesting. Change or ' +
      'delete it with update_mindmap_node / delete_mindmap_nodes. Rejected when the MindMap is locked.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        text: {
          type: 'string',
          description: 'Text of the Floating Node. Default: the same text as a Floating Node added by hand.',
        },
        children: {
          type: 'array',
          items: topicSchema(MAX_SUBTREE_DEPTH - 1),
          description: 'Topics below the Floating Node, in order.',
        },
        ref: refArgument,
      },
      required: ['mindmapId'],
    },
  },
  run: ({ store }, args) => {
    const mindMap = requireMindMap(store.getState(), args.mindmapId, 'change');
    const id = store.getState().addMindMapInnerNode(mindMap.path, {
      type: 'shape',
      position: floatingPosition(mindMap),
      label: args.text,
      isFloating: true,
      isMindMapRoot: true,
      isMainRoot: false,
    });
    if (!id) throw new CanvasToolError(`could not add a Floating Node to MindMap "${args.mindmapId}"`);
    const children = addTopicTree(store, mindMap.path, id, args.children ?? []);
    return { id, ids: flattenIds(children), children };
  },
};

/**
 * Checks that `nodeIds` name one or more unlocked, visible topics hanging from the same parent
 * topic, and returns them without repeats plus that parent. The store's span lookup would instead
 * lift other topics up to a common ancestor, so a Summary or Boundary could silently cover topics
 * the model did not name.
 */
function requireSiblings(
  state: ProjectState,
  mindMap: PageMindMap,
  nodeIds: readonly string[],
  what: string
): { parentId: string; siblingIds: string[] } {
  const siblingIds = [...new Set(nodeIds)];
  if (siblingIds.length === 0) throw new CanvasToolError('"nodeIds" must list at least one topic');
  let parentId: string | null = null;
  for (const nodeId of siblingIds) {
    const topic = requireTopic(mindMap, nodeId);
    if (topic.data.isSummaryNode) {
      throw new CanvasToolError(`"${nodeId}" is the topic of a Summary; a ${what} goes over topics of the tree`);
    }
    const parent = parentTopicId(mindMap, nodeId);
    if (!parent) {
      throw new CanvasToolError(
        `topic "${nodeId}" has no parent topic (it is the central topic or a Floating Node); a ${what} goes over topics that hang from the same parent`
      );
    }
    if (parentId === null) parentId = parent;
    else if (parent !== parentId) {
      throw new CanvasToolError(
        `the topics are not siblings: "${siblingIds[0]}" hangs from "${parentId}" but "${nodeId}" hangs from "${parent}"; a ${what} goes over topics of one parent`
      );
    }
    if (topic.hidden) {
      throw new CanvasToolError(`topic "${nodeId}" is hidden inside a folded topic; a ${what} goes over visible topics`);
    }
    requireUnlockedTopic(state, mindMap, nodeId, 'change');
  }
  return { parentId: parentId!, siblingIds };
}

interface AddSummaryArgs {
  mindmapId: string;
  nodeIds: string[];
  text?: string;
  ref?: string;
}

export const addMindMapSummaryTool: CanvasTool<AddSummaryArgs> = {
  definition: {
    name: 'add_mindmap_summary',
    description:
      'Add a Summary to a MindMap: a bracket over a set of sibling topics (topics with the same parent topic) ' +
      'leading to a new Summary topic. Returns the Summary\'s id and its topic\'s id (topicId); change the topic ' +
      'with update_mindmap_node, add topics below it with add_mindmap_children, and delete it (which removes the ' +
      'Summary) with delete_mindmap_nodes. Rejected when a topic does not exist, the topics are not siblings, a ' +
      'topic is the central topic, a Floating Node or hidden in a folded topic, or a topic or the MindMap is locked.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        nodeIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ids of the sibling topics the Summary covers.',
        },
        text: { type: 'string', description: 'Text of the Summary topic. Default: the same text as a Summary added by hand.' },
        ref: refArgument,
      },
      required: ['mindmapId', 'nodeIds'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const mindMap = requireMindMap(state, args.mindmapId);
    const { siblingIds } = requireSiblings(state, mindMap, args.nodeIds, 'Summary');
    const id = state.addMindMapSummary(mindMap.path, siblingIds, args.text);
    const summary = id ? requireMindMap(store.getState(), args.mindmapId).doc.summaries.find((s) => s.id === id) : undefined;
    if (!summary?.summaryNodeId) throw new CanvasToolError(`could not add a Summary to MindMap "${args.mindmapId}"`);
    return { id, topicId: summary.summaryNodeId };
  },
};

interface AddBoundaryArgs {
  mindmapId: string;
  nodeIds: string[];
  title?: string;
  ref?: string;
}

export const addMindMapBoundaryTool: CanvasTool<AddBoundaryArgs> = {
  definition: {
    name: 'add_mindmap_boundary',
    description:
      'Add a Boundary to a MindMap: an outline around a range of sibling topics (topics with the same parent ' +
      'topic) and everything below them, with an optional title. Returns its id. Rejected when a topic does not ' +
      'exist, the topics are not siblings, a topic is the central topic, a Floating Node or hidden in a folded ' +
      'topic, or a topic or the MindMap is locked.',
    parameters: {
      type: 'object',
      properties: {
        mindmapId: { type: 'string', description: 'Id of the MindMap.' },
        nodeIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ids of the sibling topics the Boundary goes around.',
        },
        title: { type: 'string', description: 'Title shown on the Boundary. Default: none.' },
        ref: refArgument,
      },
      required: ['mindmapId', 'nodeIds'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const mindMap = requireMindMap(state, args.mindmapId);
    const { siblingIds } = requireSiblings(state, mindMap, args.nodeIds, 'Boundary');
    const id = state.addMindMapBoundary(mindMap.path, siblingIds, args.title);
    if (!id) throw new CanvasToolError(`could not add a Boundary to MindMap "${args.mindmapId}"`);
    return { id };
  },
};

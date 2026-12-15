/**
 * Canvas Tools - create_logical_group and ungroup_logical_group
 * Path: src/canvasTools/tools/logicalGroup.ts
 */
import type { NeuroNode } from '../../types/index.ts';
import type { ProjectState } from '../../store/useProjectStore.ts';
import { CanvasToolError, type CanvasTool } from '../types.ts';
import { refArgument } from '../refs.ts';
import { requirePageObject } from '../pageObjects.ts';
import { assertUnlocked } from '../lock.ts';

const groupIdOf = (node: NeuroNode | undefined) => node?.groupId || node?.data?.groupId || undefined;

/** The current Page's members of Logical Group `groupId`, in Page order. */
function membersOf(state: ProjectState, groupId: string): string[] {
  const page = state.pages[state.activePageId];
  return (page?.nodeIds ?? []).filter((id) => groupIdOf(state.nodes[id]) === groupId);
}

interface CreateLogicalGroupArgs {
  ids: string[];
  ref?: string;
}

export const createLogicalGroupTool: CanvasTool<CreateLogicalGroupArgs> = {
  definition: {
    name: 'create_logical_group',
    description:
      'Bind objects on the current Page into a new Logical Group (they then select and move together) and return its id. ' +
      'An object already in a Logical Group brings its whole group along, as when grouping by hand. ' +
      'Rejected when a member is locked or inside a locked Frame.',
    parameters: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of at least two objects.' },
        ref: refArgument,
      },
      required: ['ids'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const named = [...new Set(args.ids)];
    for (const id of named) requirePageObject(state, id);
    if (named.length < 2) throw new CanvasToolError('a Logical Group needs at least two objects');
    // Selecting a group member by hand selects its whole group, so grouping takes the whole group in.
    const members = new Set<string>();
    for (const id of named) {
      const groupId = groupIdOf(state.nodes[id]);
      for (const member of groupId ? membersOf(state, groupId) : [id]) members.add(member);
    }
    for (const id of members) assertUnlocked('change', { nodes: state.nodes, id });
    const id = state.groupNodes([...members]);
    if (!id) throw new CanvasToolError('a Logical Group needs at least two objects');
    return { id, memberIds: [...members] };
  },
};

interface UngroupLogicalGroupArgs {
  id: string;
}

export const ungroupLogicalGroupTool: CanvasTool<UngroupLogicalGroupArgs> = {
  definition: {
    name: 'ungroup_logical_group',
    description:
      'Dissolve a Logical Group on the current Page. Its members stay where they are; only the grouping is removed. ' +
      'Rejected when a member is locked or inside a locked Frame.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Id of the Logical Group (as listed in logicalGroups by read_canvas).' },
      },
      required: ['id'],
    },
  },
  run: ({ store }, args) => {
    const state = store.getState();
    const members = membersOf(state, args.id);
    if (members.length === 0) throw new CanvasToolError(`no Logical Group with id "${args.id}" on the current Page`);
    for (const id of members) assertUnlocked('change', { nodes: state.nodes, id });
    // Safe: `args.id` is a group id here, never a Frame id (ungroupNodes would delete a Frame).
    state.ungroupNodes(args.id);
    return { id: args.id, memberIds: members };
  },
};

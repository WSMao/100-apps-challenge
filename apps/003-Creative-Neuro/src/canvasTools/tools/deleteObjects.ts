/**
 * Canvas Tools - delete_objects
 * Path: src/canvasTools/tools/deleteObjects.ts
 */
import type { CanvasTool } from '../types.ts';
import { requireUnlockedPageObject } from '../pageObjects.ts';

interface DeleteObjectsArgs {
  ids: string[];
}

const groupIdOf = (node: { groupId?: string; data?: { groupId?: string } } | undefined) =>
  node?.groupId || node?.data?.groupId || undefined;

export const deleteObjectsTool: CanvasTool<DeleteObjectsArgs> = {
  definition: {
    name: 'delete_objects',
    description:
      'Delete objects on the current Page by id, as a manual Delete does: Connectors attached to them are deleted too, ' +
      'objects inside a deleted Frame stay where they are on the Page, and a Logical Group left with one member is dissolved. ' +
      'Rejected (nothing is deleted) when an id does not exist or an object or a Frame containing it is locked.',
    parameters: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string' }, description: 'Ids of the objects to delete.' },
      },
      required: ['ids'],
    },
  },
  run: ({ store }, { ids }) => {
    const state = store.getState();
    for (const id of ids) requireUnlockedPageObject(state, id, 'delete');

    const touchedGroups = new Set(ids.map((id) => groupIdOf(state.nodes[id])).filter((gid) => gid !== undefined));
    state.batchDelete([...ids], []);

    // A Logical Group needs two members: dissolve what is left of the groups the delete touched.
    for (const groupId of touchedGroups) {
      const remaining = Object.values(store.getState().nodes).filter((n) => groupIdOf(n) === groupId);
      if (remaining.length === 1) store.getState().ungroupNodes(groupId);
      else if (remaining.length === 0) store.getState().setGroupStyle(groupId, null);
    }
    return { deletedIds: ids };
  },
};

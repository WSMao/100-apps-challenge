/**
 * Creative-Neuro Store - merging many store writes into one Undo step
 * Path: src/store/historyGesture.ts
 *
 * A drag writes the store on every mousemove; an AI batch (src/canvasTools) runs many actions.
 * `beginHistoryStep()` pauses Zundo and snapshots the scene; `commit()` resumes tracking and pushes
 * that snapshot as ONE Undo entry, exactly like the Page drag / resize coordinators. It pushes nothing
 * when no undo-tracked key (project, boards, pages, nodes, edges, activePageId) changed, judged by the
 * same equality Zundo uses (`isHistoryStateEqual`), so a Page-settings-only batch is still a step.
 * `rollback()` instead puts the snapshot back without any Undo entry.
 */
import { useProjectStore, type BoundProjectStore } from './projectStore.ts';
import { isHistoryStateEqual } from './slices/historyConfig.ts';

export interface HistoryStep {
  commit: () => void;
  rollback: () => void;
}

export function beginHistoryStep(store: BoundProjectStore = useProjectStore): HistoryStep {
  const startState = store.getState();
  const startSnapshot = {
    project: startState.project,
    boards: startState.boards,
    pages: startState.pages,
    nodes: startState.nodes,
    edges: startState.edges,
    activePageId: startState.activePageId,
  };
  const temporal = store.temporal.getState();
  const wasTracking = temporal.isTracking;
  if (wasTracking) temporal.pause();

  let ended = false;
  const finish = (): boolean => {
    if (ended) return false;
    ended = true;
    return true;
  };
  const resume = () => {
    if (wasTracking) store.temporal.getState().resume();
  };

  return {
    commit: () => {
      if (!finish()) return;
      resume();
      const now = store.getState();
      if (isHistoryStateEqual(startSnapshot, now)) return;
      store.temporal.setState((t) => {
        const pastStates = [...t.pastStates, startSnapshot as any];
        if (pastStates.length > 100) pastStates.shift();
        return { pastStates, futureStates: [] };
      });
    },
    rollback: () => {
      if (!finish()) return;
      store.setState(startSnapshot);
      resume();
    },
  };
}

export function beginHistoryGesture(): () => void {
  return beginHistoryStep().commit;
}

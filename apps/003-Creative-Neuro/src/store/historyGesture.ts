/**
 * Creative-Neuro Store - continuous-gesture history merging
 * Path: src/store/historyGesture.ts
 *
 * A drag writes the store on every mousemove. `beginHistoryGesture()` pauses Zundo and snapshots the
 * pre-gesture scene; the returned `end()` resumes tracking and pushes that snapshot as ONE Undo entry
 * (only if the scene actually changed), exactly like the Page drag / resize coordinators.
 */
import { useProjectStore } from './projectStore.ts';

export function beginHistoryGesture(): () => void {
  const startState = useProjectStore.getState();
  const startSnapshot = {
    project: startState.project,
    boards: startState.boards,
    pages: startState.pages,
    nodes: startState.nodes,
    edges: startState.edges,
    activePageId: startState.activePageId,
  };
  const temporal = useProjectStore.temporal.getState();
  const wasTracking = temporal.isTracking;
  if (wasTracking) temporal.pause();

  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (wasTracking) useProjectStore.temporal.getState().resume();
    const now = useProjectStore.getState();
    if (now.nodes === startSnapshot.nodes && now.edges === startSnapshot.edges) return;
    useProjectStore.temporal.setState((t) => {
      const pastStates = [...t.pastStates, startSnapshot as any];
      if (pastStates.length > 100) pastStates.shift();
      return { pastStates, futureStates: [] };
    });
  };
}

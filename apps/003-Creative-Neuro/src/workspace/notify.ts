import { useProjectStore } from '../store/projectStore.ts';

/** Shows a short message in the app's feedback toast. */
export function notify(message: string): void {
  useProjectStore.getState().setToolFeedback({ message, timestamp: Date.now() });
}

/** The documents open in the editor, one per tab. Pure logic; each keeps its own history. */
import { isSaved, type AnnotationDocument } from '../annotation/document';

export interface Tab {
  /** Also the number in the tab's title; numbers are not reused. */
  readonly id: number;
  readonly document: AnnotationDocument;
}

export interface Tabs {
  readonly tabs: readonly Tab[];
  /** `null` while there are no tabs. */
  readonly activeId: number | null;
  readonly nextId: number;
}

export const NO_TABS: Tabs = { tabs: [], activeId: null, nextId: 1 };

/** Adds the document as the last tab and shows it. */
export function openTab({ tabs, nextId }: Tabs, document: AnnotationDocument): Tabs {
  const tab = { id: nextId, document };
  return { tabs: [...tabs, tab], activeId: nextId, nextId: nextId + 1 };
}

export function selectTab(state: Tabs, id: number): Tabs {
  return { ...state, activeId: id };
}

export function closeTab(state: Tabs, id: number): Tabs {
  const index = state.tabs.findIndex((t) => t.id === id);
  if (index < 0) return state;
  const tabs = state.tabs.filter((t) => t.id !== id);
  // The tab that moves into its place, or else the one before.
  const neighbour = tabs[index] ?? tabs[index - 1];
  const activeId = state.activeId === id ? (neighbour?.id ?? null) : state.activeId;
  return { ...state, tabs, activeId };
}

/** Changes one tab's document; a closed tab is left alone. */
export function updateTab(
  state: Tabs,
  id: number,
  change: (document: AnnotationDocument) => AnnotationDocument,
): Tabs {
  const tabs = state.tabs.map((t) => (t.id === id ? { ...t, document: change(t.document) } : t));
  return { ...state, tabs };
}

export function activeTab({ tabs, activeId }: Tabs): Tab | null {
  return tabs.find((t) => t.id === activeId) ?? null;
}

export function unsavedCount({ tabs }: Tabs): number {
  return tabs.filter((t) => !isSaved(t.document)).length;
}

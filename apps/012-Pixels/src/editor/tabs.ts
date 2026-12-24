/** The documents open in the editor, one per tab. Pure logic; each keeps its own history. */
import {
  apply,
  createBoard,
  imageLayer,
  isSaved,
  markSaved,
  type AnnotationDocument,
  type Point,
  type Style,
} from '../annotation/document';
import type { PixelImage } from '../ipc/pixels';

export interface Tab {
  /** Also the number in the tab's title; numbers are not reused. */
  readonly id: number;
  /** `null` in a blank tab, which has no base yet. */
  readonly document: AnnotationDocument | null;
}

export interface Tabs {
  readonly tabs: readonly Tab[];
  /** `null` while there are no tabs. */
  readonly activeId: number | null;
  readonly nextId: number;
}

export const NO_TABS: Tabs = { tabs: [], activeId: null, nextId: 1 };

/** Adds the document as the last tab and shows it. */
export function openTab({ tabs, nextId }: Tabs, document: AnnotationDocument | null): Tabs {
  const tab = { id: nextId, document };
  return { tabs: [...tabs, tab], activeId: nextId, nextId: nextId + 1 };
}

export function openBlankTab(state: Tabs): Tabs {
  return openTab(state, null);
}

/**
 * Puts imported images into the tab `id`, or a new one if `null`; a tab closed meanwhile
 * takes nothing. The first becomes the base of a blank tab; every other one is a layer,
 * centred on `centre` or on what is in view.
 */
export function importImages(
  state: Tabs,
  id: number | null,
  images: readonly PixelImage[],
  style: Style,
  centre?: Point,
): Tabs {
  if (images.length === 0) return state;
  const opened = id === null ? openBlankTab(state) : state;
  const target = id ?? opened.activeId;
  const tab = opened.tabs.find((t) => t.id === target);
  if (!tab) return state;
  let document = tab.document;
  for (const image of images) {
    if (!document) document = createBoard(image);
    else {
      const annotation = imageLayer(document, image, style, centre);
      document = apply(document, { type: 'add', annotation });
    }
  }
  const tabs = opened.tabs.map((t) => (t === tab ? { ...t, document } : t));
  return { ...opened, tabs };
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

/** No tabs left. */
export function closeAllTabs(state: Tabs): Tabs {
  return { ...state, tabs: [], activeId: null };
}

/** Changes one tab's document; a closed tab is left alone. */
export function updateTab(
  state: Tabs,
  id: number,
  change: (document: AnnotationDocument) => AnnotationDocument,
): Tabs {
  const tabs = state.tabs.map((t) =>
    t.id === id && t.document ? { ...t, document: change(t.document) } : t,
  );
  return { ...state, tabs };
}

/** Records that `written`, a value of one tab's document, is now in a file. */
export function markTabSaved(state: Tabs, written: AnnotationDocument, path?: string): Tabs {
  const of = state.tabs.find((t) => t.document?.base === written.base);
  return of ? updateTab(state, of.id, (d) => markSaved(d, written, path)) : state;
}

export function activeTab({ tabs, activeId }: Tabs): Tab | null {
  return tabs.find((t) => t.id === activeId) ?? null;
}

export function unsavedCount({ tabs }: Tabs): number {
  return tabs.filter((t) => t.document && !isSaved(t.document)).length;
}

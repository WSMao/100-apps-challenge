import { describe, expect, it } from 'vitest';
import { apply, createDocument, markSaved, redo, undo } from '../annotation/document';
import { image } from '../test/fakePixels';
import {
  activeTab,
  closeTab,
  importImages,
  NO_TABS,
  openBlankTab,
  openTab, selectTab,
  unsavedCount,
  updateTab,
} from './tabs';

const style = { color: '#000000', width: 2, fontSize: 24 };
const line = {
  type: 'add',
  annotation: { kind: 'line', style, from: { x: 0, y: 0 }, to: { x: 5, y: 5 } },
} as const;

const two = () => openTab(openTab(NO_TABS, createDocument(image(10, 10))), createDocument(image(20, 20)));
const ids = ({ tabs }: ReturnType<typeof two>) => tabs.map((t) => t.id);

describe('tabs', () => {
  it('opens each document in its own tab and shows the newest', () => {
    const tabs = two();

    expect(ids(tabs)).toEqual([1, 2]);
    expect(activeTab(tabs)!.document!.base.width).toBe(20);
    expect(activeTab(selectTab(tabs, 1))!.document!.base.width).toBe(10);
  });

  it('keeps undo and redo to the tab that was edited', () => {
    let tabs = two();
    tabs = updateTab(tabs, 1, (d) => apply(d, line));
    tabs = updateTab(tabs, 2, (d) => apply(d, line));

    tabs = updateTab(tabs, 1, undo);

    expect(tabs.tabs.map((t) => t.document!.annotations.length)).toEqual([0, 1]);
    tabs = updateTab(tabs, 2, redo);
    expect(tabs.tabs[0].document!.future).toHaveLength(1);
    expect(tabs.tabs[1].document!.future).toHaveLength(0);
  });

  it('shows a neighbour after closing the tab in view', () => {
    const three = selectTab(openTab(two(), createDocument(image(30, 30))), 2);

    const without2 = closeTab(three, 2);
    expect(activeTab(without2)!.id).toBe(3);
    expect(activeTab(closeTab(without2, 3))!.id).toBe(1);
    expect(activeTab(closeTab(closeTab(without2, 3), 1))).toBeNull();
    // Closing another tab leaves the view alone, and numbers are not reused.
    expect(activeTab(closeTab(three, 1))!.id).toBe(2);
    expect(ids(openTab(closeTab(two(), 2), createDocument(image(1, 1))))).toEqual([1, 3]);
  });

  it('counts the documents that are not in a file', () => {
    let tabs = two();
    expect(unsavedCount(tabs)).toBe(2);

    tabs = updateTab(tabs, 1, (d) => markSaved(d, d));

    expect(unsavedCount(tabs)).toBe(1);
  });
});

describe('blank tabs and imports', () => {
  it('opens a blank tab that has nothing to lose', () => {
    const state = openBlankTab(NO_TABS);

    expect(activeTab(state)).toEqual({ id: 1, document: null });
    expect(unsavedCount(state)).toBe(0);
  });

  it('lays a pasted image on a blank tab as its backdrop, and a layer after that', () => {
    const base = image(40, 40);
    const blank = openBlankTab(NO_TABS);

    const state = importImages(blank, 1, [base, image(10, 10)], style);

    expect(state.tabs).toHaveLength(1);
    const [backdrop, layer] = activeTab(state)!.document!.annotations;
    expect(backdrop.kind === 'image' && backdrop.image).toBe(base);
    expect(layer.kind).toBe('image');
    expect(activeTab(state)!.document!.base).toMatchObject({ width: 40, height: 40 });
    expect(unsavedCount(state)).toBe(1);
  });

  it('opens a tab for the image when there is none, and ignores a tab since closed', () => {
    const state = importImages(NO_TABS, null, [image(10, 10)], style);
    expect(activeTab(state)!.document!.annotations.map((a) => a.kind)).toEqual(['image']);

    expect(importImages(state, 99, [image(10, 10)], style)).toBe(state);
  });
});

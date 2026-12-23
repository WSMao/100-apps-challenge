import { describe, expect, it } from 'vitest';
import { apply, createDocument, markSaved, redo, undo } from '../annotation/document';
import { image } from '../test/fakePixels';
import { activeTab, closeTab, NO_TABS, openTab, selectTab, unsavedCount, updateTab } from './tabs';

const style = { color: '#000000', width: 2, fontSize: 24 };
const line = {
  type: 'add',
  annotation: { kind: 'line', style, from: { x: 0, y: 0 }, to: { x: 5, y: 5 } },
} as const;

const two = () => openTab(openTab(NO_TABS, createDocument(image(10, 10))), createDocument(image(20, 20)));
const titles = ({ tabs }: ReturnType<typeof two>) => tabs.map((t) => t.title);

describe('tabs', () => {
  it('opens each document in its own tab and shows the newest', () => {
    const tabs = two();

    expect(titles(tabs)).toEqual(['圖片 1', '圖片 2']);
    expect(activeTab(tabs)!.document.base.width).toBe(20);
    expect(activeTab(selectTab(tabs, 1))!.document.base.width).toBe(10);
  });

  it('keeps undo and redo to the tab that was edited', () => {
    let tabs = two();
    tabs = updateTab(tabs, 1, (d) => apply(d, line));
    tabs = updateTab(tabs, 2, (d) => apply(d, line));

    tabs = updateTab(tabs, 1, undo);

    expect(tabs.tabs.map((t) => t.document.annotations.length)).toEqual([0, 1]);
    tabs = updateTab(tabs, 2, redo);
    expect(tabs.tabs[0].document.future).toHaveLength(1);
    expect(tabs.tabs[1].document.future).toHaveLength(0);
  });

  it('shows a neighbour after closing the tab in view', () => {
    const three = selectTab(openTab(two(), createDocument(image(30, 30))), 2);

    const without2 = closeTab(three, 2);
    expect(activeTab(without2)!.title).toBe('圖片 3');
    expect(activeTab(closeTab(without2, 3))!.title).toBe('圖片 1');
    expect(activeTab(closeTab(closeTab(without2, 3), 1))).toBeNull();
    // Closing another tab leaves the view alone, and numbers are not reused.
    expect(activeTab(closeTab(three, 1))!.title).toBe('圖片 2');
    expect(titles(openTab(closeTab(two(), 2), createDocument(image(1, 1))))).toEqual([
      '圖片 1',
      '圖片 3',
    ]);
  });

  it('counts the documents that are not in a file', () => {
    let tabs = two();
    expect(unsavedCount(tabs)).toBe(2);

    tabs = updateTab(tabs, 1, (d) => markSaved(d, d));

    expect(unsavedCount(tabs)).toBe(1);
  });
});

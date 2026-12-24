import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePixels, image } from '../test/fakePixels';
import { Editor } from './Editor';

afterEach(cleanup);

const shown = () => screen.getByLabelText<HTMLCanvasElement>('截圖');

describe('Editor', () => {
  it('says so while there is no capture yet', async () => {
    const { api } = fakePixels();

    await act(async () => void render(<Editor api={api} />));

    expect(screen.getByText('尚無截圖')).toBeTruthy();
  });

  it('shows each completed capture at its own pixel size', async () => {
    const { api, listeners } = fakePixels();
    await act(async () => void render(<Editor api={api} />));

    await act(async () => listeners.add(image(120, 80)));
    expect([shown().width, shown().height]).toEqual([120, 80]);

    await act(async () => listeners.add(image(30, 40)));
    expect([shown().width, shown().height]).toEqual([30, 40]);
  });

  it('shows a capture that finished before the editor loaded', async () => {
    const { api, inbox } = fakePixels();
    inbox.push(image(5, 6));

    await act(async () => void render(<Editor api={api} />));

    expect([shown().width, shown().height]).toEqual([5, 6]);
  });

  it('reports a failed capture and clears the report on the next success', async () => {
    const { api, listeners } = fakePixels();
    await act(async () => void render(<Editor api={api} />));

    await act(async () => listeners.failed('no screen at (0, 0)'));
    expect(screen.getByRole('alert').textContent).toBe('截圖失敗：no screen at (0, 0)');

    await act(async () => listeners.add(image(2, 2)));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('explains a missing screen recording permission and offers the settings page', async () => {
    const { api, listeners } = fakePixels();
    await act(async () => void render(<Editor api={api} />));
    expect(screen.queryByRole('button', { name: '打開系統設定' })).toBeNull();

    await act(async () => listeners.permissionRequired());
    expect(screen.getByRole('alert').textContent).toContain('螢幕錄製');
    expect(screen.getByRole('alert').textContent).toContain('重新啟動 Pixels');

    await act(async () => screen.getByRole('button', { name: '打開系統設定' }).click());
    expect(api.openScreenRecordingSettings).toHaveBeenCalledOnce();
  });
});

describe('Editor annotating', () => {
  // jsdom lays nothing out, so the canvas is given its on-screen box by hand: a 200x100
  // capture shown at half size.
  async function open() {
    const { api, listeners, inbox } = fakePixels();
    inbox.push(image(200, 100));
    await act(async () => void render(<Editor api={api} />));
    shown().getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    // Synthetic events carry no active pointer to capture.
    shown().setPointerCapture = () => {};
    return { api, listeners };
  }

  function drag(from: [number, number], to: [number, number]) {
    const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
    fireEvent.pointerDown(shown(), at(from));
    fireEvent.pointerMove(shown(), at(to));
    fireEvent.pointerUp(shown(), at(to));
  }

  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
  const press = (name: string) => fireEvent.click(button(name));
  const key = (init: KeyboardEventInit) => fireEvent.keyDown(window, init);
  // Each enabled history button is a step that can be taken.
  const history = () => [!button('復原').disabled, !button('重做').disabled];
  // Whether a mark is selected; a click on empty capture selects the backdrop instead.
  const selected = () => Number(shown().dataset.marks) > 0;

  it.each(['箭頭', '直線', '矩形'])('draws with the %s tool and undoes it', async (tool) => {
    await open();
    expect(history()).toEqual([false, false]);

    press(tool);
    drag([10, 10], [60, 40]);

    expect([selected(), ...history()]).toEqual([true, true, false]);
    press('復原');
    expect([selected(), ...history()]).toEqual([false, false, true]);
  });

  it('selects, moves and deletes an annotation', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('選取');

    drag([90, 45], [90, 45]);
    expect(selected()).toBe(false);
    drag([30, 10], [30, 30]);
    expect(selected()).toBe(true);
    drag([80, 45], [80, 45]);
    drag([30, 30], [30, 30]);
    expect(selected()).toBe(true);

    key({ key: 'Backspace' });
    expect(selected()).toBe(false);
    expect(history()).toEqual([true, false]);
  });

  it('restyles the selection, and styles what is drawn next', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);

    press('藍色');
    fireEvent.change(screen.getByLabelText('粗細'), { target: { value: '12' } });
    expect(button('藍色').getAttribute('aria-pressed')).toBe('true');

    press('復原');
    press('復原');
    press('復原');
    expect(history()).toEqual([false, true]);
  });

  it.each([
    ['macOS', { metaKey: true }, { key: 'Z', metaKey: true, shiftKey: true }],
    ['Windows', { ctrlKey: true }, { key: 'y', ctrlKey: true }],
  ])('undoes and redoes with the %s keys', async (_, undoModifier, redoKey) => {
    await open();
    press('矩形');
    drag([10, 10], [60, 40]);

    key({ key: 'z', ...undoModifier });
    expect(history()).toEqual([false, true]);
    key(redoKey);
    expect(history()).toEqual([true, false]);
  });

  it('starts a new document for the next capture', async () => {
    const { listeners } = await open();
    press('直線');
    drag([10, 10], [60, 10]);

    await act(async () => listeners.add(image(20, 20)));

    expect([selected(), ...history()]).toEqual([false, false, false]);
  });

  /** A drag that passes through each point. */
  function trace(...points: [number, number][]) {
    const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
    fireEvent.pointerDown(shown(), at(points[0]));
    for (const point of points.slice(1)) fireEvent.pointerMove(shown(), at(point));
    fireEvent.pointerUp(shown(), at(points.at(-1)!));
  }
  const click = (x: number, y: number) => trace([x, y]);
  const box = () => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: '文字內容' });
  const type = (value: string) => fireEvent.change(box()!, { target: { value } });
  const enter = (init?: KeyboardEventInit) => fireEvent.keyDown(box()!, { key: 'Enter', ...init });
  const reopen = () => fireEvent.doubleClick(shown(), { clientX: 15, clientY: 15 });

  function write(value: string) {
    press('文字');
    click(10, 10);
    type(value);
    enter();
  }

  it.each(['畫筆', '螢光筆'])('keeps the path drawn with the %s tool', async (tool) => {
    await open();

    press(tool);
    trace([10, 10], [60, 10], [60, 40]);

    // The next stroke can start anywhere, so the last one is not left selected.
    expect([selected(), ...history()]).toEqual([false, true, false]);
    press('選取');
    click(60, 25);
    expect(selected()).toBe(true);
    press('藍色');
    fireEvent.keyDown(window, { key: 'Backspace' });
    press('復原');
    press('復原');
    press('復原');
    expect(history()).toEqual([false, true]);
  });

  it('places a numbered marker with each click', async () => {
    await open();

    press('編號');
    click(20, 20);
    click(30, 20);

    press('復原');
    expect(history()).toEqual([true, true]);
    press('選取');
    click(20, 20);
    expect(selected()).toBe(true);
  });

  it('writes a text annotation and edits it again', async () => {
    await open();

    write('說明');
    expect(box()).toBeNull();
    expect([selected(), ...history()]).toEqual([true, true, false]);

    press('選取');
    reopen();
    expect(box()!.value).toBe('說明');
    type('新的說明');
    fireEvent.blur(box()!);
    reopen();
    expect(box()!.value).toBe('新的說明');
    fireEvent.keyDown(box()!, { key: 'Escape' });

    press('復原');
    press('文字');
    click(15, 15);
    expect(box()!.value).toBe('說明');
  });

  it('keeps typing keys to the text box', async () => {
    await open();
    write('甲');
    reopen();

    fireEvent.keyDown(box()!, { key: 'Backspace' });
    fireEvent.keyDown(box()!, { key: 'z', metaKey: true });
    enter({ shiftKey: true });
    // Enter that only confirms an input method candidate.
    enter({ isComposing: true });
    enter({ keyCode: 229 });

    expect(box()).toBeTruthy();
    expect([selected(), ...history()]).toEqual([true, true, false]);
  });

  it('drops a cancelled or blank text, and deletes one that is emptied', async () => {
    await open();
    press('文字');
    click(10, 10);
    type('算了');
    fireEvent.keyDown(box()!, { key: 'Escape' });
    click(10, 10);
    enter();
    expect([box(), ...history()]).toEqual([null, false, false]);

    write('甲');
    reopen();
    type('');
    enter();
    expect([selected(), ...history()]).toEqual([false, true, false]);
  });

  it('changes the font size of the selected text', async () => {
    await open();
    write('甲');

    fireEvent.change(screen.getByLabelText('字級'), { target: { value: '48' } });

    press('復原');
    expect(history()).toEqual([true, true]);
  });
});

describe('Editor shortcuts and modifier keys', () => {
  // A 200x100 capture shown at half size.
  async function open() {
    const { api, inbox } = fakePixels();
    inbox.push(image(200, 100));
    await act(async () => void render(<Editor api={api} />));
    const place = () => {
      const { width, height } = shown();
      shown().getBoundingClientRect = () => new DOMRect(0, 0, width / 2, height / 2);
    };
    place();
    shown().setPointerCapture = () => {};
    return { api, place };
  }
  type Init = { shiftKey?: boolean; altKey?: boolean };
  function drag(from: [number, number], to: [number, number], init: Init = {}) {
    const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0, ...init });
    fireEvent.pointerDown(shown(), at(from));
    fireEvent.pointerMove(shown(), at(to));
    fireEvent.pointerUp(shown(), at(to));
  }
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
  const press = (name: string) => fireEvent.click(button(name));
  const key = (init: KeyboardEventInit) => fireEvent.keyDown(window, init);
  const pressed = (name: string) => button(name).getAttribute('aria-pressed') === 'true';
  // Whether a mark is selected; a click on empty capture selects the backdrop instead.
  const selected = () => Number(shown().dataset.marks) > 0;
  /** Clicks at a screen point with the select tool and says whether something is there. */
  const hitAt = (at: [number, number]) => {
    press('選取');
    drag(at, at);
    return selected();
  };

  it.each([
    ['a', '箭頭'],
    ['l', '直線'],
    ['r', '矩形'],
    ['p', '畫筆'],
    ['h', '螢光筆'],
    ['t', '文字'],
    ['n', '編號'],
    ['m', '馬賽克'],
    ['b', '模糊'],
    ['c', '裁切'],
    ['v', '選取'],
  ])('takes up a tool with its letter: %s', async (letter, tool) => {
    await open();
    press('直線');
    if (letter === 'l') press('選取');

    key({ key: letter });

    expect(pressed(tool)).toBe(true);
  });

  it('names the letter in the tooltip', async () => {
    await open();
    expect(button('箭頭').title).toBe('箭頭 (A)');
  });

  it('goes back to selecting with Esc', async () => {
    await open();
    key({ key: 'r' });
    key({ key: 'Escape' });
    expect(pressed('選取')).toBe(true);
  });

  it('leaves letters alone while a modifier is held', async () => {
    await open();
    key({ key: 'r', metaKey: true });
    expect(pressed('選取')).toBe(true);
  });

  it('crops by dragging an edge, and both edges at a corner', async () => {
    const { place } = await open();
    press('裁切');
    // The right edge (screen 100 = image 200) dragged in by 20 screen pixels: 40 image pixels.
    drag([99, 25], [79, 25]);
    place();
    expect([shown().width, shown().height]).toEqual([160, 100]);

    press('裁切');
    // The top left corner of what is left dragged in by image (40, 20).
    drag([1, 1], [21, 11]);
    place();
    expect([shown().width, shown().height]).toEqual([120, 80]);
  });

  it('still crops to a dragged rectangle from inside the picture', async () => {
    const { place } = await open();
    press('裁切');
    drag([10, 10], [60, 40]);
    place();
    expect([shown().width, shown().height]).toEqual([100, 60]);
  });

  it('draws a level line with Shift held', async () => {
    await open();
    press('直線');
    // Image (10, 20) to (190, 28): about 2.5 degrees, snapped level.
    drag([5, 10], [95, 14], { shiftKey: true });
    key({ key: 'Escape' });
    expect(hitAt([94, 10])).toBe(true);
    expect(hitAt([95, 22])).toBe(false);
  });

  it('draws a square with Shift held', async () => {
    await open();
    press('矩形');
    drag([10, 10], [40, 20], { shiftKey: true });
    // The bottom edge is at image y 80, screen 40, not at the dragged 20.
    expect(hitAt([25, 40])).toBe(true);
  });

  it('moves along one axis with Shift held', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('選取');
    // 80 across and 30 down in the image: only across.
    drag([30, 10], [70, 25], { shiftKey: true });
    expect(hitAt([90, 10])).toBe(true);
    expect(hitAt([90, 25])).toBe(false);
  });

  it('copies an annotation by dragging it with Option held, in one step', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('選取');
    drag([30, 10], [30, 30], { altKey: true });

    expect(hitAt([30, 10])).toBe(true);
    expect(hitAt([30, 30])).toBe(true);
    press('復原');
    expect(hitAt([30, 30])).toBe(false);
    expect(hitAt([30, 10])).toBe(true);
  });

  it('duplicates the selection with Cmd+D', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('選取');
    drag([30, 10], [30, 10]);
    key({ key: 'd', metaKey: true });
    // The copy is the one selected: deleting it leaves the original.
    expect(selected()).toBe(true);
    key({ key: 'Backspace' });
    expect(hitAt([30, 10])).toBe(true);
    key({ key: 'Backspace' });
    expect(hitAt([30, 10])).toBe(false);
  });

  it('nudges the selection with the arrow keys, by 10 with Shift', async () => {
    await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('選取');
    drag([30, 10], [30, 10]);
    key({ key: 'ArrowDown', shiftKey: true });
    key({ key: 'ArrowDown', shiftKey: true });
    // 20 image pixels down is 10 on screen.
    expect(hitAt([30, 20])).toBe(true);
    expect(hitAt([30, 10])).toBe(false);
  });

  /** Two level lines, at screen y 10 and 30, the select tool taken up. */
  async function twoLines() {
    const opened = await open();
    press('直線');
    drag([10, 10], [60, 10]);
    press('直線');
    drag([10, 30], [60, 30]);
    press('選取');
    return opened;
  }
  const click = (at: [number, number], init: { metaKey?: boolean } = {}) => {
    const point = { clientX: at[0], clientY: at[1], button: 0, ...init };
    fireEvent.pointerDown(shown(), point);
    fireEvent.pointerUp(shown(), point);
  };

  it('adds to and takes from the selection with Cmd-click, then deletes both in one step', async () => {
    await twoLines();
    click([30, 10]);
    click([30, 30], { metaKey: true });
    click([30, 10], { metaKey: true });
    click([30, 10], { metaKey: true });

    key({ key: 'Backspace' });
    expect(hitAt([30, 10])).toBe(false);
    expect(hitAt([30, 30])).toBe(false);
    press('復原');
    expect(hitAt([30, 10])).toBe(true);
    expect(hitAt([30, 30])).toBe(true);
  });

  it('drags every selected annotation together', async () => {
    await twoLines();
    click([30, 10]);
    click([30, 30], { metaKey: true });
    drag([30, 10], [80, 10]);

    expect(hitAt([90, 10])).toBe(true);
    expect(hitAt([90, 30])).toBe(true);
    expect(hitAt([20, 30])).toBe(false);
  });

  it('a plain click on something else selects only that', async () => {
    await twoLines();
    click([30, 10]);
    click([30, 30], { metaKey: true });
    click([30, 30]);
    key({ key: 'Backspace' });
    expect(hitAt([30, 10])).toBe(true);
  });

  it('selects what a box dragged over empty space touches', async () => {
    await twoLines();
    // From well clear of both lines, which grab within reach of their ends.
    drag([2, 45], [90, 2]);
    key({ key: 'Backspace' });
    expect(hitAt([30, 10])).toBe(false);
    expect(hitAt([30, 30])).toBe(false);
  });

  it('selects only the kinds left ticked in the select filter', async () => {
    await twoLines();
    press('矩形');
    drag([70, 5], [95, 45]);
    press('選取');
    press('可選取的物件');
    fireEvent.click(screen.getByRole('checkbox', { name: '直線' }));

    drag([2, 2], [98, 48]);
    key({ key: 'Backspace' });
    // The lines stay; the rectangle is gone.
    expect(hitAt([30, 10])).toBe(false);
    // The menu closed with the press on the picture.
    press('可選取的物件');
    const all = screen.getByRole<HTMLInputElement>('checkbox', { name: '全部' });
    expect([all.checked, all.indeterminate]).toEqual([false, true]);
    fireEvent.click(all);
    expect(hitAt([30, 10])).toBe(true);
    expect(hitAt([95, 25])).toBe(false);
    // Ticked again, it clears every kind.
    press('可選取的物件');
    fireEvent.click(screen.getByRole('checkbox', { name: '全部' }));
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: '直線' }).checked).toBe(false);
  });

  it.each(['箭頭', '矩形', '裁切'])('drops a %s half drawn on Esc, keeping the tool; a second Esc selects', async (name) => {
    await open();
    press(name);
    const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
    fireEvent.pointerDown(shown(), at([20, 10]));
    fireEvent.pointerMove(shown(), at([80, 40]));

    key({ key: 'Escape' });
    fireEvent.pointerUp(shown(), at([80, 40]));

    expect(button('復原').disabled).toBe(true);
    expect([shown().width, shown().height]).toEqual([200, 100]);
    expect(button(name).getAttribute('aria-pressed')).toBe('true');
    key({ key: 'Escape' });
    expect(button('選取').getAttribute('aria-pressed')).toBe('true');
  });

  it('takes its shortcuts by key position with a Chinese input method on', async () => {
    await open();
    key({ key: 'Process', code: 'KeyA' });
    expect(button('箭頭').getAttribute('aria-pressed')).toBe('true');
    const width = () => (screen.getByLabelText<HTMLSelectElement>('粗細')).value;
    const before = width();
    key({ key: '【', code: 'BracketLeft' });
    expect(width()).not.toBe(before);
  });

  it('resizes the board by its edges when selecting with nothing selected', async () => {
    const { place } = await open();
    // The right edge, dragged out by 20 screen pixels: 40 picture pixels.
    drag([99, 25], [119, 25]);
    expect([shown().width, shown().height]).toEqual([240, 100]);
    place();
    // The bottom left corner, dragged in.
    drag([1, 49], [11, 39]);
    expect([shown().width, shown().height]).toEqual([220, 80]);
    press('復原');
    press('復原');
    expect([shown().width, shown().height]).toEqual([200, 100]);
  });

  it('sizes the board from its right-click menu, to a paper size or typed in', async () => {
    await open();
    fireEvent.contextMenu(shown(), { clientX: 50, clientY: 25 });
    await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '調整白板大小…' })));
    const dialog = screen.getByRole('dialog', { name: '白板大小' });
    // The board is wider than tall, so the paper is offered lying down.
    fireEvent.click(within(dialog).getByRole('button', { name: /A4/ }));
    expect(within(dialog).getByLabelText<HTMLInputElement>('寬').value).toBe('1754');
    await act(async () => void fireEvent.click(within(dialog).getByRole('button', { name: '套用' })));
    expect([shown().width, shown().height]).toEqual([1754, 1240]);

    fireEvent.contextMenu(shown(), { clientX: 10, clientY: 10 });
    await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '調整白板大小…' })));
    const typed = screen.getByRole('dialog', { name: '白板大小' });
    fireEvent.change(within(typed).getByLabelText('寬'), { target: { value: '300' } });
    fireEvent.change(within(typed).getByLabelText('高'), { target: { value: '0' } });
    expect(within(typed).getByRole<HTMLButtonElement>('button', { name: '套用' }).disabled).toBe(true);
    fireEvent.change(within(typed).getByLabelText('高'), { target: { value: '150' } });
    await act(async () => void fireEvent.click(within(typed).getByRole('button', { name: '套用' })));
    expect([shown().width, shown().height]).toEqual([300, 150]);
    press('復原');
    expect([shown().width, shown().height]).toEqual([1754, 1240]);
  });

  it('copies the picture right-clicked, or else the whole board', async () => {
    const { api } = await open();
    const items = () => screen.queryAllByRole('menuitem').map((item) => item.textContent);
    const copied = () => vi.mocked(api.copyImage).mock.lastCall![0];
    // Board grown to 240 wide, so the board and the capture on it differ in size.
    press('選取');
    drag([99, 25], [119, 25]);

    // On the capture: it alone, at its size, and it is selected.
    fireEvent.contextMenu(shown(), { clientX: 30, clientY: 25 });
    expect(items()).toEqual(['複製圖片', '調整白板大小…']);
    await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '複製圖片' })));
    expect([copied().width, copied().height]).toEqual([200, 100]);
    expect(shown().dataset.selection).toBe('1');

    // On the white past it: the whole board.
    fireEvent.contextMenu(shown(), { clientX: 110, clientY: 25 });
    await act(async () => void fireEvent.click(screen.getByRole('menuitem', { name: '複製整個白板' })));
    expect([copied().width, copied().height]).toEqual([240, 100]);

    // On a mark: the whole board too, and the board's size stays out of the menu.
    press('直線');
    drag([20, 10], [80, 10]);
    fireEvent.contextMenu(shown(), { clientX: 50, clientY: 10 });
    expect(items()).toEqual(['複製整個白板']);
  });

  it('lets go of the selection on a press beside the picture, then grabs the edge from outside', async () => {
    await open();
    press('矩形');
    drag([20, 10], [60, 30]);
    press('選取');
    expect(Number(shown().dataset.selection)).toBe(1);
    const stage = shown().parentElement!;
    // Beside the picture, away from its edges.
    fireEvent.pointerDown(stage, { clientX: 150, clientY: 25, button: 0 });
    expect(shown().dataset.selection).toBe('0');
    // Just outside the right edge, dragged further out by 20 screen pixels.
    stage.setPointerCapture = () => {};
    fireEvent.pointerDown(stage, { clientX: 103, clientY: 25, button: 0 });
    fireEvent.pointerMove(stage, { clientX: 123, clientY: 25, button: 0 });
    fireEvent.pointerUp(stage, { clientX: 123, clientY: 25, button: 0 });
    expect(shown().width).toBe(240);
  });

  it('aligns what is selected, and spaces three evenly, each in one undo step', async () => {
    await open();
    press('矩形');
    drag([10, 15], [20, 20]);
    drag([40, 25], [60, 30]);
    press('選取');
    expect(screen.queryByRole('group', { name: '對齊' })).toBeNull();
    // A box around both selects them, and brings up the ways to align.
    drag([70, 35], [8, 12]);
    expect(shown().dataset.marks).toBe('2');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '水平均分' }).disabled).toBe(true);

    press('靠左對齊');
    // The second rectangle's left edge now lies at 10 on screen, under the first.
    const markAt = (at: [number, number]) => {
      drag([95, 48], [95, 48]);
      drag(at, at);
      return shown().dataset.marks === '1';
    };
    expect(markAt([10, 27])).toBe(true);
    expect(markAt([40, 27])).toBe(false);
    press('復原');
    expect(markAt([40, 27])).toBe(true);
  });

  it('selects the capture with a click, then moves and resizes it apart from the board', async () => {
    await open();
    press('矩形');
    drag([60, 30], [80, 40]);
    press('選取');
    // Not selected, a drag over the capture boxes the marks and leaves it where it is.
    drag([55, 25], [90, 45]);
    expect([shown().dataset.selection, shown().dataset.marks]).toEqual(['1', '1']);
    // A click on it selects the capture itself.
    drag([10, 10], [10, 10]);
    expect([shown().dataset.selection, shown().dataset.marks]).toEqual(['1', '0']);
    // Selected, it moves: the board keeps its size, white where the capture left.
    drag([10, 10], [20, 15]);
    expect([shown().width, shown().height]).toEqual([200, 100]);
    press('復原');
    // Its corner handle resizes it: from (200, 100) to (100, 50) in picture pixels.
    drag([100, 50], [50, 25]);
    expect([shown().width, shown().height]).toEqual([200, 100]);
    expect(button('復原').disabled).toBe(false);
  });

  it('keeps the picture its size on screen while the board grows', async () => {
    await open();
    const stage = shown().parentElement!;
    // Room for 100 x 50 inside the padding: the 200 x 100 picture is fitted at half size.
    Object.defineProperty(stage, 'clientWidth', { value: 148 });
    Object.defineProperty(stage, 'clientHeight', { value: 98 });
    drag([99, 25], [119, 25]);
    expect(shown().width).toBe(240);
    // Still half size: 240 picture pixels are 120 on screen, the stage scrolling for the rest.
    expect(shown().style.width).toBe('120px');
    expect(shown().style.height).toBe('50px');
  });

  it('leaves the board alone while something is selected', async () => {
    await open();
    press('直線');
    drag([20, 10], [80, 10]);
    press('選取');
    drag([50, 10], [50, 10]);
    expect(Number(shown().dataset.selection)).toBe(1);
    drag([99, 40], [119, 40]);
    expect(shown().width).toBe(200);
  });

  it('shows the shortcut in the tooltips of undo and redo', async () => {
    await open();
    expect(button('復原').title).toMatch(/^復原 \((⌘Z|Ctrl\+Z)\)$/);
  });

  it('steps the width with [ and ]', async () => {
    await open();
    const width = () => (screen.getByLabelText('粗細') as HTMLSelectElement).value;
    const before = width();
    key({ key: ']' });
    expect(Number(width())).toBeGreaterThan(Number(before));
    key({ key: '[' });
    key({ key: '[' });
    expect(Number(width())).toBeLessThan(Number(before));
  });

  it('copies with Cmd+C and saves with Cmd+S', async () => {
    const { api } = await open();
    await act(async () => key({ key: 'c', metaKey: true }));
    expect(api.copyImage).toHaveBeenCalledOnce();
    // Not saved yet: Cmd+S asks where.
    await act(async () => key({ key: 's', metaKey: true }));
    expect(api.saveImageAs).toHaveBeenCalledOnce();
    // Saved: Cmd+S writes over that file, Cmd+Shift+S asks again.
    await act(async () => key({ key: 's', metaKey: true }));
    expect(api.overwriteImage.mock.lastCall![1]).toMatch(/^\/elsewhere\/Pixels_.*\.png$/);
    await act(async () => key({ key: 's', metaKey: true, shiftKey: true }));
    expect(api.saveImageAs).toHaveBeenCalledTimes(2);
  });
});

describe('Editor zoom', () => {
  it('zooms the picture on screen with the wheel, leaving the picture and the toolbars alone', async () => {
    const { api, inbox } = fakePixels();
    inbox.push(image(200, 100));
    await act(async () => void render(<Editor api={api} />));
    const stage = shown().parentElement!;
    const toolbar = screen.getByRole('toolbar', { name: '標註工具' });
    const toolbarBefore = toolbar.outerHTML;

    fireEvent.wheel(stage, { deltaY: -200, clientX: 10, clientY: 10 });
    const width = parseFloat(shown().style.width);
    expect(width).toBeGreaterThan(200);
    expect(stage.classList.contains('zoomed')).toBe(true);
    expect([shown().width, shown().height]).toEqual([200, 100]);
    expect(toolbar.outerHTML).toBe(toolbarBefore);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '復原' }).disabled).toBe(true);

    fireEvent.wheel(stage, { deltaY: 200, clientX: 10, clientY: 10 });
    fireEvent.wheel(stage, { deltaY: 200, clientX: 10, clientY: 10 });
    expect(parseFloat(shown().style.width)).toBeLessThan(width);

    // Far in, each picture pixel is a sharp square, up to 64 screen pixels wide.
    for (let i = 0; i < 40; i++) fireEvent.wheel(stage, { deltaY: -400, clientX: 10, clientY: 10 });
    expect(parseFloat(shown().style.width)).toBe(200 * 64);
    expect(shown().style.imageRendering).toBe('pixelated');

    // Cmd and + or - step, Cmd+1 is the picture's own size.
    fireEvent.keyDown(window, { key: '1', metaKey: true });
    expect(shown().style.width).toBe('');
    fireEvent.keyDown(window, { key: '=', metaKey: true });
    expect(parseFloat(shown().style.width)).toBe(250);
    fireEvent.keyDown(window, { key: '-', metaKey: true });
    fireEvent.keyDown(window, { key: '-', metaKey: true });
    expect(parseFloat(shown().style.width)).toBe(160);

    stage.scrollLeft = 300;
    stage.scrollTop = 200;
    fireEvent.keyDown(window, { key: '0', metaKey: true });
    expect(shown().style.width).toBe('');
    expect([stage.scrollLeft, stage.scrollTop]).toEqual([0, 0]);
  });
});

describe('Editor redacting and cropping', () => {
  // A 200x100 capture shown at half size.
  async function open() {
    const { api, inbox } = fakePixels();
    inbox.push(image(200, 100));
    await act(async () => void render(<Editor api={api} />));
    const place = () => {
      const { width, height } = shown();
      shown().getBoundingClientRect = () => new DOMRect(0, 0, width / 2, height / 2);
    };
    place();
    shown().setPointerCapture = () => {};
    return { api, place };
  }
  function drag(from: [number, number], to: [number, number]) {
    const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY, button: 0 });
    fireEvent.pointerDown(shown(), at(from));
    fireEvent.pointerMove(shown(), at(to));
    fireEvent.pointerUp(shown(), at(to));
  }
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
  const press = (name: string) => fireEvent.click(button(name));
  const size = () => [shown().width, shown().height];

  it.each(['馬賽克', '模糊'])('covers a region with %s, adjustable until output', async (tool) => {
    await open();
    press(tool);
    drag([10, 10], [60, 40]);
    expect(shown().dataset.selection).not.toBe('0');

    fireEvent.change(screen.getByLabelText('強度'), { target: { value: '32' } });
    press('選取');
    drag([30, 20], [40, 20]);
    fireEvent.keyDown(window, { key: 'Backspace' });

    for (let i = 0; i < 4; i++) press('復原');
    expect(button('復原').disabled).toBe(true);
  });

  it('crops on release, copies the cropped picture, and undoes it', async () => {
    const { api, place } = await open();
    press('裁切');
    drag([10, 10], [60, 40]);
    place();

    expect(size()).toEqual([100, 60]);
    // Back to selecting, so the next drag does not crop again.
    expect(button('選取').getAttribute('aria-pressed')).toBe('true');
    await act(async () => press('複製'));
    expect(api.copyImage.mock.lastCall![0]).toMatchObject({ width: 100, height: 60 });

    press('復原');
    expect(size()).toEqual([200, 100]);
  });

  it('places the pointer on the cropped picture where it is in the image', async () => {
    const { place } = await open();
    press('直線');
    drag([20, 20], [50, 20]);
    press('裁切');
    drag([10, 10], [60, 40]);
    place();
    expect(shown().dataset.selection).toBe('0');

    // Image (60, 40) is now (20, 10) on screen.
    drag([20, 10], [20, 10]);
    expect(shown().dataset.selection).not.toBe('0');
  });
});

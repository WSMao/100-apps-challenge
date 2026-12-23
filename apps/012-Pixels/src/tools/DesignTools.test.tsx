import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tool } from '../ipc/pixels';
import { fakePixels, image } from '../test/fakePixels';
import { Overlay } from '../overlay/Overlay';
import { DesignTools } from './DesignTools';

// A 400×300 viewport over an 800×600 frame: one CSS pixel is two image pixels.
beforeEach(() => {
  vi.stubGlobal('innerWidth', 400);
  vi.stubGlobal('innerHeight', 300);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(tool: Tool) {
  const { api, listeners } = fakePixels();
  render(<DesignTools api={api} />);
  api.frozenFrame.mockResolvedValue(image(800, 600));
  await act(async () => listeners.tool(tool));
  return { api, listeners };
}

const reading = () => screen.getByRole('status').textContent;

function drag(label: string, from: [number, number], to: [number, number], keys = {}) {
  fireEvent.pointerDown(screen.getByLabelText(label), { button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(screen.getByLabelText('設計小工具'), { clientX: to[0], clientY: to[1], ...keys });
  fireEvent.pointerUp(screen.getByLabelText('設計小工具'), { button: 0, clientX: to[0], clientY: to[1] });
}

describe('pixel ruler', () => {
  it('reveals the overlay with a ruler measured in image pixels', async () => {
    const { api } = await open('ruler');

    expect(api.revealOverlay).toHaveBeenCalledTimes(1);
    expect(reading()).toBe('320 px（寬 320，高 0）0.0°');
  });

  it('rotates and resizes when an end is dragged', async () => {
    await open('ruler');

    drag('像素尺終點', [280, 150], [200, 210]);

    expect(reading()).toBe('200 px（寬 160，高 120）36.9°');
  });

  it('moves as a whole, keeping its length, when the body is dragged', async () => {
    await open('ruler');

    drag('像素尺', [200, 150], [210, 180]);

    expect(screen.getByLabelText('像素尺起點').getAttribute('cx')).toBe('130');
    expect(screen.getByLabelText('像素尺起點').getAttribute('cy')).toBe('180');
    expect(reading()).toBe('320 px（寬 320，高 0）0.0°');
  });

  it('snaps to 45 degree steps while Shift is held', async () => {
    await open('ruler');

    drag('像素尺終點', [280, 150], [280, 155], { shiftKey: true });

    expect(reading()).toMatch(/高 0）0\.0°$/);
  });

  it('re-measures when the overlay window changes size', async () => {
    await open('ruler');

    vi.stubGlobal('innerWidth', 800);
    fireEvent(window, new Event('resize'));

    expect(reading()).toBe('160 px（寬 160，高 0）0.0°');
  });
});

describe('protractor', () => {
  it('measures the angle between its two arms', async () => {
    await open('protractor');

    expect(reading()).toBe('90.0°');
  });

  it('follows an arm being dragged', async () => {
    await open('protractor');

    drag('量角器第二臂', [200, 75], [250, 100]);

    expect(reading()).toBe('45.0°');
  });

  it('measures from wherever the vertex is put', async () => {
    await open('protractor');

    drag('量角器頂點', [200, 150], [125, 150]);

    // From (125, 150) one arm runs due right, the other up and to the right.
    expect(reading()).toBe('45.0°');
  });
});

describe('crosshair', () => {
  it('follows the cursor and shows its position in image pixels', async () => {
    await open('crosshair');

    fireEvent.pointerMove(screen.getByLabelText('設計小工具'), { clientX: 100, clientY: 50 });

    expect(reading()).toBe('200, 100');
    expect(screen.getByLabelText('垂直準線').style.left).toBe('100px');
    expect(screen.getByLabelText('水平準線').style.top).toBe('50px');
  });
});

describe('color picker', () => {
  // Image pixel (200, 100) is orange; it is under the CSS point (100, 50).
  async function openOnOrange() {
    const frame = image(800, 600);
    frame.data.set([255, 128, 0, 255], (100 * 800 + 200) * 4);
    const { api, listeners } = fakePixels();
    render(<DesignTools api={api} />);
    api.frozenFrame.mockResolvedValue(frame);
    await act(async () => listeners.tool('picker'));
    return { api };
  }
  const surface = () => screen.getByLabelText('設計小工具');

  it('shows the magnifier and the color under the cursor', async () => {
    await openOnOrange();

    fireEvent.pointerMove(surface(), { clientX: 100, clientY: 50 });

    expect(screen.getByText('200, 100')).toBeTruthy();
    expect(screen.getByText('#FF8000')).toBeTruthy();
  });

  const click = (x = 100, y = 50, button = 0) =>
    fireEvent.pointerUp(surface(), { button, clientX: x, clientY: y });
  const press = (name: string) =>
    act(async () => void fireEvent.click(screen.getByRole('button', { name })));

  it('shows the color under the cursor as HEX, RGB and HSL', async () => {
    await openOnOrange();

    fireEvent.pointerMove(surface(), { clientX: 100, clientY: 50 });

    expect(screen.getByText('rgb(255, 128, 0)')).toBeTruthy();
    expect(screen.getByText('hsl(30, 100%, 50%)')).toBeTruthy();
  });

  it('holds the clicked color so that each format is one click to copy', async () => {
    const { api } = await openOnOrange();
    click();
    // Moving on no longer changes it.
    fireEvent.pointerMove(surface(), { clientX: 0, clientY: 0 });

    await press('複製 hsl(30, 100%, 50%)');
    await press('複製 #FF8000');

    expect(api.copyText.mock.calls).toEqual([['hsl(30, 100%, 50%)'], ['#FF8000']]);
    expect(screen.getByText('已複製 #FF8000')).toBeTruthy();
    expect(api.pickColor).not.toHaveBeenCalled();
  });

  it('says why copying failed', async () => {
    const { api } = await openOnOrange();
    api.copyText.mockRejectedValue('busy');
    click();

    await press('複製 #FF8000');

    expect(screen.getByRole('alert').textContent).toContain('busy');
  });

  it.each(['完成', 'Escape'])('hands the held color to the palette on %s', async (how) => {
    const { api } = await openOnOrange();
    click();
    expect(api.pickColor).not.toHaveBeenCalled();

    if (how === 'Escape') fireEvent.keyDown(window, { key: 'Escape' });
    else await press(how);

    expect(api.pickColor).toHaveBeenCalledExactlyOnceWith('#FF8000');
    expect(api.cancelCapture).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('設計小工具')).toBeNull();
  });

  it('holds the last pixel at the very edge, and ignores other buttons', async () => {
    await openOnOrange();

    click(100, 50, 2);
    expect(screen.queryByRole('button', { name: '完成' })).toBeNull();

    click(400, 300);
    expect(screen.getByRole('button', { name: '複製 #000000' })).toBeTruthy();
  });
});

describe('closing', () => {
  it.each<Tool>(['ruler', 'protractor', 'crosshair', 'picker'])('closes the %s on Escape, cancelling once', async (tool) => {
    const { api, listeners } = fakePixels();
    render(
      <>
        <Overlay api={api} />
        <DesignTools api={api} />
      </>,
    );
    api.frozenFrame.mockResolvedValue(image(800, 600));
    await act(async () => listeners.tool(tool));

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByLabelText('設計小工具')).toBeNull();
    expect(api.cancelCapture).toHaveBeenCalledTimes(1);
  });

  it('gets out of the way when a capture starts', async () => {
    const { listeners } = await open('ruler');

    await act(async () => listeners.frozen());

    expect(screen.queryByLabelText('設計小工具')).toBeNull();
  });
});

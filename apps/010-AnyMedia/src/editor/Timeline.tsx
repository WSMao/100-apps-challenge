import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, type PointerEvent } from 'react';
import { formatDuration } from '../formatDuration.ts';
import { startOf, totalOf } from './clips.ts';
import type { Editor, Zone } from './useEditor.ts';
import type { FilmStrip } from './useFilm.ts';

/** Height of the ruler, where a press always moves the white line. */
const ruler = 32;
/** Height of the empty space below the clips, where drawing a box can always begin. */
const below = 16;
/** How far above the timeline that can begin as well. */
const around = 24;
/** How many pixels of the side wheel make it twice as large, and of the wheel events that stand for a pinch. */
const wheelDoubles = 240;
const pinchDoubles = 70;
/** How near an edge the mouse takes hold of it, in pixels. */
const reach = 14;
const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
const mostPictures = 160;

const percentOf = (length: number) => (seconds: number) => `${(seconds / length) * 100}%`;

const Ruler = memo(function Ruler({ length, zoom }: { length: number; zoom: number }) {
  const percent = percentOf(length);
  const every = steps.find((step) => step >= length / (10 * zoom)) ?? steps.at(-1)!;
  return (
    <div aria-hidden="true" className="absolute inset-x-0 top-0 h-8 overflow-hidden text-xs leading-[18px] text-muted tabular-nums">
      {Array.from({ length: Math.ceil(length / every) }, (_, n) => (
        <span key={n} className="absolute top-0.5 h-6 border-l border-line pl-[5px]" style={{ left: percent(n * every) }}>
          {formatDuration(n * every)}
        </span>
      ))}
    </div>
  );
});

/** The pictures of one clip, each where it falls in the clip. */
const Strip = memo(function Strip({ film, start, end, count }: { film: FilmStrip; start: number; end: number; count: number }) {
  const length = film.secondsPerPicture * film.pictures.length;
  const percent = percentOf(end - start);
  const each = length / count;
  const first = Math.floor(start / each);
  const cells = Array.from({ length: Math.max(0, Math.ceil(end / each) - first) }, (_, n) => first + n);
  return cells.map((n) => {
    const picture = film.pictures[Math.min(film.pictures.length - 1, Math.floor(((n + 0.5) * each) / film.secondsPerPicture))];
    if (!picture) return null;
    const { url, columns, rows, column, row } = picture;
    const along = (at: number, of: number) => (of > 1 ? `${(at / (of - 1)) * 100}%` : '0%');
    return (
      <div key={n} className="absolute inset-y-0 overflow-hidden border-r border-ground" style={{ left: percent(n * each - start), width: percent(each) }}>
        <div
          className="absolute left-1/2 h-full min-w-full -translate-x-1/2"
          style={{
            aspectRatio: film.ratio,
            backgroundImage: `url("${url}")`,
            backgroundSize: `${columns * 100}% ${rows * 100}%`,
            backgroundPosition: `${along(column, columns)} ${along(row, rows)}`,
          }}
        />
      </div>
    );
  });
});

interface Props {
  editor: Editor;
  /** Length of the video in seconds. */
  length: number;
  film: FilmStrip | null;
}

/** The kept parts one after another, on a scale as long as the video. */
export function Timeline({ editor, length, film }: Props) {
  const { x, clips, drag, hover, zoom, selected } = editor;
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const zoomBefore = useRef(zoom);
  /** The time under the mouse while the wheel zooms, and how far that is from the left of the view. */
  const anchor = useRef<{ at: number; px: number } | null>(null);
  const percent = percentOf(length);
  const total = totalOf(clips);
  const lifted = drag?.kind === 'clip' && drag.moved ? drag : null;

  // Keeps the white line in sight, and in the middle while zooming, unless the mouse says where.
  useLayoutEffect(() => {
    const view = box.current;
    if (!view || drag) return;
    const at = (x / length) * view.clientWidth * zoom;
    const zoomed = zoomBefore.current !== zoom;
    zoomBefore.current = zoom;
    const mouse = anchor.current;
    anchor.current = null;
    if (zoomed && mouse) {
      view.scrollLeft = (mouse.at / length) * view.scrollWidth - mouse.px;
      return;
    }
    if (zoomed || at < view.scrollLeft + 20 || at > view.scrollLeft + view.clientWidth - 20) view.scrollLeft = at - view.clientWidth / 2;
  }, [x, zoom, length, drag]);

  // Not React's: that one may not keep the page from scrolling sideways.
  const turn = useEffectEvent((event: WheelEvent) => {
    const view = box.current!;
    // A pinch comes as a wheel with Control, also from a mouse whose side wheel was set to zoom.
    const pinch = event.ctrlKey || event.metaKey;
    // Up and down scrolls the page, and Shift scrolls the timeline, as everywhere.
    if (!pinch && (event.shiftKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY))) return;
    event.preventDefault();
    if (drag) return;
    const px = event.clientX - view.getBoundingClientRect().left;
    // Turned again before the page was drawn, it is still the same time.
    const at = anchor.current?.at ?? ((view.scrollLeft + px) / view.scrollWidth) * length;
    const pixels = (pinch ? -event.deltaY || event.deltaX : event.deltaX) * (event.deltaMode === event.DOM_DELTA_LINE ? 16 : 1);
    if (editor.zoomBy(2 ** (Math.max(-120, Math.min(120, pixels)) / (pinch ? pinchDoubles : wheelDoubles)))) anchor.current = { at, px };
  });
  const pressAround = useEffectEvent((event: globalThis.PointerEvent) => {
    const target = event.target as Element;
    const { left, top, width } = line.current!.getBoundingClientRect();
    const isAround = !line.current!.contains(target) && event.clientY > top - around && !target.closest('button, input, select, a');
    if (event.button !== 0 || !isAround) return;
    // From here on the timeline gets the moves.
    line.current!.setPointerCapture(event.pointerId);
    editor.press(((event.clientX - left) / width) * length, 0, 'around', event.metaKey);
  });
  useEffect(() => {
    const view = box.current!;
    // The space around the timeline is part of it here, so that nobody has to aim.
    const section = view.closest('section') ?? view;
    view.addEventListener('wheel', turn, { passive: false });
    section.addEventListener('pointerdown', pressAround);
    return () => {
      view.removeEventListener('wheel', turn);
      section.removeEventListener('pointerdown', pressAround);
    };
  }, []);

  function pointer({ clientX, clientY, currentTarget }: PointerEvent) {
    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    const y = clientY - top;
    const zone: Zone = y < ruler ? 'ruler' : y < height - below ? 'clips' : 'below';
    return { at: ((clientX - left) / width) * length, perPixel: length / width, zone };
  }

  function press(event: PointerEvent) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const { at, perPixel, zone } = pointer(event);
    editor.press(at, reach * perPixel, zone, event.metaKey);
  }

  function move(event: PointerEvent) {
    const { at, perPixel } = pointer(event);
    if (drag) editor.pull(at, 5 * perPixel);
    else if (event.pointerType === 'mouse') editor.pass(at);
  }

  return (
    <div ref={box} data-testid="timeline-view" className="-my-2 overflow-x-auto py-2">
      <div style={{ width: `${zoom * 100}%` }}>
        <div
          ref={line}
          role="slider"
          tabIndex={0}
          aria-label="時間軸"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(x)}
          aria-valuetext={formatDuration(Math.floor(x))}
          onPointerDown={press}
          onPointerMove={move}
          onPointerUp={editor.release}
          onPointerCancel={editor.release}
          onPointerLeave={() => editor.pass(null)}
          className="relative h-30 cursor-pointer touch-none select-none"
        >
          <Ruler length={length} zoom={zoom} />
          <div className="absolute inset-x-0 top-8 bottom-4 rounded-[10px] bg-surface" />
          <ul aria-label="保留的片段">
            {clips.map(({ start, end }, index) => {
              const held = lifted !== null && index >= lifted.to && index < lifted.to + lifted.group.length;
              const chosen = selected.includes(index);
              const from = startOf(index, clips);
              return (
                <li
                  key={index}
                  aria-current={chosen}
                  aria-label={`第 ${index + 1} 段：${formatDuration(start)} 到 ${formatDuration(end)}`}
                  className={`absolute top-8 bottom-4 overflow-hidden rounded-[9px] bg-line ${held ? 'z-1 shadow-xl shadow-black/60' : ''}`}
                  style={{ left: percent(held ? lifted.left + from - startOf(lifted.to, clips) : from), width: `calc(${percent(end - start)} - 2px)` }}
                >
                  {film && <Strip film={film} start={start} end={end} count={Math.min(mostPictures, Math.round(12 * zoom))} />}
                  <div className={`absolute inset-0 rounded-[9px] border-x-14 border-y-4 ${chosen ? 'border-accent' : 'border-idle'}`} />
                  {(['left', 'right'] as const).map((side) => (
                    // As wide as where a press takes hold of the edge.
                    <span
                      key={side}
                      data-testid={`${side}-edge`}
                      style={{ [side]: 0, width: `min(${reach}px, 33%)` }}
                      className="absolute inset-y-0 flex cursor-ew-resize items-center justify-center"
                    >
                      <span className="h-6 w-[3px] max-w-1/3 rounded-full bg-ground" />
                    </span>
                  ))}
                </li>
              );
            })}
          </ul>
          {drag?.kind === 'box' && drag.moved && (
            <div
              data-testid="box"
              className="pointer-events-none absolute top-7 bottom-2 z-2 rounded-md border border-accent bg-accent/20"
              style={{ left: percent(Math.min(drag.at, drag.to)), width: percent(Math.abs(drag.to - drag.at)) }}
            />
          )}
          {hover !== null && (
            <div data-testid="hover-line" className="pointer-events-none absolute top-5.5 bottom-4 z-2 border-l-2 border-dashed border-white" style={{ left: percent(hover) }}>
              <span className="absolute -top-5.5 left-1.5 rounded-[5px] bg-ground px-1.5 text-xs leading-5 tabular-nums">{formatDuration(Math.floor(hover))}</span>
            </div>
          )}
          <div
            data-testid="playhead"
            className="pointer-events-none absolute top-3 bottom-2.5 z-2 w-[3px] -translate-x-1/2 rounded-sm bg-white shadow-[0_0_0_1px_var(--color-ground)]"
            style={{ left: percent(x) }}
          >
            <div className="absolute -top-1 -left-1.5 h-4.5 w-[15px] rounded-t-sm rounded-b-lg bg-white" />
          </div>
        </div>
      </div>
    </div>
  );
}

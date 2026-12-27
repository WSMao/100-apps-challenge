import { useEffect, useRef, useState } from 'react';
import type { Segment } from '../../shared/clip.ts';
import type { PlayerHandle } from '../preview/player.ts';
import { cutAt, dropPlace, held, moved, nextCut, nextSkip, placeAt, skips, startOf, stretched, totalOf, touchedBy, trimmedTo, without, type CutKind } from './clips.ts';

export type Drag =
  | { kind: 'head' }
  | {
      /** Choosing clips by drawing over them. */
      kind: 'box';
      at: number;
      to: number;
      /** What was chosen before, which this adds to. */
      base: number[];
      /** The clip it began on, which a click without drawing adds or takes out. */
      index: number | null;
      /** Whether a click without drawing moves the white line. */
      aims: boolean;
      moved: boolean;
    }
  | {
      kind: 'clip' | 'start' | 'end';
      index: number;
      /** The clips that move along, this one among them. */
      group: number[];
      /** Where the mouse went down, and how far into the clip, or what moves, that was. */
      at: number;
      into: number;
      was: Segment[];
      moved: boolean;
      /** Before which of the others it would land, and where it hangs meanwhile. */
      to: number;
      left: number;
    };

interface State {
  /** The white line: seconds on the timeline, which has only the kept parts. */
  x: number;
  clips: Segment[];
  past: Segment[][];
  future: Segment[][];
  drag: Drag | null;
  /** Where the mouse is while it previews. */
  hover: number | null;
  skim: boolean;
  /** A clip was clicked, so the one under the white line is selected. */
  picked: boolean;
  /** Clips chosen together, in their order. */
  many: number[];
  /** How many times normal speed. 0 is stopped, below 0 goes backwards. */
  speed: number;
  zoom: number;
  note: string;
  /** Why the typed seconds cannot be used. */
  trimProblem: string | null;
}

/** What a press on the timeline can land on: the times, the row of clips, the space below it, or the page around. */
export type Zone = 'ruler' | 'clips' | 'below' | 'around';

const range = (from: number, length: number) => Array.from({ length }, (_, n) => from + n);
const movedNote = (group: number[], to: number) => (group.length > 1 ? `已移動 ${group.length} 段。` : `已移到第 ${to + 1} 段。`);

const tickMs = 40;
const fastest = 8;

/** Finer for long videos, so that a cut can still be aimed. */
export const maxZoomOf = (length: number) => Math.min(256, Math.max(16, length / 10));

/**
 * The timeline and the player together. The player only knows the video; this knows what was cut away, and
 * keeps the picture at the position: the mouse's while it previews, else the white line's.
 */
export function useEditor(length: number, player: { current: PlayerHandle | null }) {
  const [state, setState] = useState<State>(() => ({
    x: 0,
    clips: length > 0 ? [{ start: 0, end: length }] : [],
    past: [],
    future: [],
    drag: null,
    hover: null,
    skim: true,
    picked: false,
    many: [],
    speed: 0,
    zoom: 1,
    note: '滑鼠移到時間軸上就能剪，拖動片段可以換順序。',
    trimProblem: null,
  }));
  // Several things can happen before the page is drawn again, so the newest is kept here.
  const now = useRef(state);
  const shown = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  /** The clip being played. */
  const playing = useRef(0);
  /** Where the player was told it has to skip to next. */
  const cued = useRef<number | null>(null);
  /** Fires right at the end of a clip, which is mostly between two ticks. */
  const atEnd = useRef<number | undefined>(undefined);
  /** Typing "12" is one step to undo, and starts from the clips as they were before the "1". */
  const typing = useRef<{ side: string; from: Segment[] } | null>(null);

  const playsItself = (speed: number) => speed > 0 && speed <= (player.current?.maxRate ?? 0);

  function show(seconds: number) {
    if (Math.abs(seconds - shown.current) < 0.0005) return;
    shown.current = seconds;
    // A hair late rather than early: early would be the picture before.
    player.current?.seek(seconds + 0.001);
  }

  function update(changes: Partial<State>) {
    now.current = { ...now.current, ...changes };
    setState(now.current);
    const { x, hover, clips, speed } = now.current;
    if (!playsItself(speed) && clips.length > 0) show(placeAt(hover ?? x, clips).source);
  }

  function change(clips: Segment[], note: string, x = now.current.x, many: number[] = []) {
    const old = now.current;
    typing.current = null;
    // The mouse has to move again before it counts: what is under it is something else now.
    update({ clips, note, many, hover: null, past: [...old.past, old.clips], future: [], x: held(x, clips), trimProblem: null });
    if (!playsItself(old.speed)) return;
    // It plays on from the new position.
    const { index, source } = placeAt(now.current.x, clips);
    playing.current = index;
    window.clearTimeout(atEnd.current);
    atEnd.current = undefined;
    if (Math.abs(source - (player.current?.currentTime() ?? source)) > 0.1) {
      shown.current = source;
      player.current?.seek(source);
    }
  }

  /** Cuts where the mouse is while it previews, else at the white line. */
  function cut(kind: CutKind) {
    const { x, hover, speed, clips, drag, many } = now.current;
    if (drag) return;
    const result =
      kind === 'drop' && many.length > 0 ? without(many, x, clips) : cutAt(kind, speed === 0 && hover !== null ? hover : x, clips);
    if (result.problem !== undefined) update({ note: result.problem });
    else change(result.clips, result.note, result.x);
  }

  function travel(way: 'past' | 'future') {
    const { past, future, clips, x, drag } = now.current;
    if (drag) return;
    const next = way === 'past' ? past.at(-1) : future[0];
    if (!next) return update({ note: way === 'past' ? '沒有可以復原的步驟。' : '沒有可以重做的步驟。' });
    run(0);
    typing.current = null;
    update({
      clips: next,
      many: [],
      x: held(x, next),
      trimProblem: null,
      ...(way === 'past'
        ? { past: past.slice(0, -1), future: [clips, ...future], note: '已復原。' }
        : { past: [...past, clips], future: future.slice(1), note: '已重做。' }),
    });
  }

  function swap(way: 1 | -1) {
    const { x, hover, clips, many } = now.current;
    const { index, into } = placeAt(hover ?? x, clips);
    const group = many.length > 0 ? many : [index];
    const to = group[0]! + way;
    if (to < 0 || to > clips.length - group.length) return;
    const next = moved(group, to, clips);
    if (many.length > 0) change(next, movedNote(group, to), x, range(to, group.length));
    else change(next, movedNote(group, to), startOf(to, next) + into);
  }

  function run(speed: number) {
    window.clearInterval(timer.current);
    window.clearTimeout(atEnd.current);
    atEnd.current = undefined;
    cued.current = null;
    const before = now.current.speed;
    if (speed !== 0 && !player.current) return update({ note: '這支影片無法預覽，不能播放。' });
    const { clips, hover } = now.current;
    if (speed !== 0 && clips.length === 0) return;
    // Told to stop before anything is shown, so the player does not wander off meanwhile.
    if (playsItself(before) && !playsItself(speed)) player.current?.pause();
    // From where the mouse previews, when it does.
    const from = speed !== 0 && before === 0 && hover !== null ? hover : now.current.x;
    const x = speed > 0 && from >= held(Infinity, clips) - 0.01 ? 0 : from;
    if (playsItself(speed)) {
      const { index, source } = placeAt(x, clips);
      playing.current = index;
      if (!playsItself(before)) show(source);
      update({ speed, hover: null, x });
      player.current!.play(speed);
    } else {
      // Where it was stopped is not where it was last sent to.
      if (playsItself(before)) shown.current = -1;
      update({ speed, hover: null, x });
    }
    if (speed === 0) return;
    let last = performance.now();
    timer.current = window.setInterval(() => {
      const passed = (performance.now() - last) / 1000;
      last = performance.now();
      if (playsItself(speed)) follow();
      else leap(passed * speed);
    }, tickMs);
  }

  /** The player plays; the white line goes along, and skips what was cut away. */
  function follow() {
    const { clips, speed } = now.current;
    if (!player.current) return;
    const index = playing.current;
    const clip = clips[index]!;
    const time = player.current.currentTime();
    // Still on its way to this clip; only after that comes the next.
    if (time === null) return;
    const ahead = nextSkip(index, clips);
    if (cued.current !== (ahead?.to ?? null)) {
      cued.current = ahead?.to ?? null;
      player.current.prepare(cued.current);
    }
    if (time < clip.end - 0.01 && !player.current.hasEnded()) {
      if (ahead) player.current.approach((ahead.at - startOf(index, clips) - (time - clip.start)) / speed, speed);
      const left = ((clip.end - time) / speed) * 1000;
      if (left < tickMs) {
        atEnd.current ??= window.setTimeout(() => {
          atEnd.current = undefined;
          follow();
        }, left);
      }
      return update({ x: held(startOf(index, clips) + Math.max(0, time - clip.start), clips) });
    }
    const next = clips[index + 1];
    if (!next) {
      update({ x: held(Infinity, clips) });
      return run(0);
    }
    playing.current = index + 1;
    if (skips(time, next.start)) {
      shown.current = next.start;
      cued.current = null;
      player.current.skipTo(next.start, speed);
    }
    update({ x: startOf(index + 1, clips) });
  }

  /** Backwards, or faster than the player can: picture after picture. */
  function leap(by: number) {
    const { x, clips } = now.current;
    const next = x + by;
    update({ x: held(next, clips) });
    if (next <= 0 || next >= totalOf(clips)) run(0);
  }

  /** The player started or stopped by itself: clicked inside, or by a key for media. */
  function playChanged() {
    const { speed } = now.current;
    if (!player.current) return;
    const paused = player.current.isPaused();
    if (speed === 0 && !paused) {
      const time = player.current.currentTime();
      const { clips, x } = now.current;
      // Not at the position, so only on its way to being stopped.
      if (time === null || Math.abs(time - placeAt(x, clips).source) > 1) return;
      run(1);
    } else if (playsItself(speed) && paused && !player.current.hasEnded()) run(0);
  }

  useEffect(
    () => () => {
      window.clearInterval(timer.current);
      window.clearTimeout(atEnd.current);
    },
    [],
  );

  // The site did not say how long the video is, and now the player has.
  const { clips } = state;
  useEffect(() => {
    if (length > 0 && now.current.clips.length === 0) update({ clips: [{ start: 0, end: length }] });
  });

  /** The clips chosen by hand, also when that is only the one that was clicked. */
  function chosen(): number[] {
    const { many, picked, x, clips } = now.current;
    return many.length > 0 || !picked ? many : [placeAt(x, clips).index];
  }

  function choose(many: number[], changes: Partial<State>) {
    update({ ...changes, many, picked: false, note: many.length > 0 ? `已選 ${many.length} 段，可以一起刪除或拖動。` : now.current.note });
  }

  const canAim = state.speed === 0 && state.hover !== null;
  return {
    ...state,
    /** Where the mouse previews, or null. */
    hover: canAim ? state.hover : null,
    /** The clips chosen together, else the one pointed at, else the one that was clicked. */
    selected: state.many.length > 0 ? state.many : canAim || state.picked ? [placeAt(canAim ? state.hover! : state.x, clips).index] : [],
    cut,
    undo: () => travel('past'),
    redo: () => travel('future'),
    swap,
    playChanged,
    stop: () => run(0),
    toggle: () => run(now.current.speed === 0 ? 1 : 0),
    /** Pressed again, it goes faster the same way. */
    shuttle(way: 1 | -1) {
      const { speed } = now.current;
      run(speed * way > 0 ? way * Math.min(fastest, Math.abs(speed) * 2) : way);
    },
    step(by: number) {
      run(0);
      update({ x: held(now.current.x + by, now.current.clips) });
    },
    jump(way: 1 | -1) {
      run(0);
      update({ x: nextCut(way, now.current.x, now.current.clips) });
    },
    toggleSkim: () => update({ skim: !now.current.skim, hover: null }),
    zoomTo: (zoom: number) => update({ zoom: Math.min(maxZoomOf(length), Math.max(1, zoom)) }),
    /** Says whether there was still something to zoom. */
    zoomBy(factor: number): boolean {
      const { zoom } = now.current;
      update({ zoom: Math.min(maxZoomOf(length), Math.max(1, zoom * factor)) });
      return now.current.zoom !== zoom;
    },
    trim(side: 'head' | 'tail', text: string) {
      if (typing.current?.side !== side) typing.current = { side, from: now.current.clips };
      const { from } = typing.current;
      const { clips, problem } = trimmedTo(side, text, from, length);
      if (!clips) return update({ trimProblem: problem });
      run(0);
      const { past, x } = now.current;
      update({
        clips,
        many: [],
        hover: null,
        x: held(x, clips),
        past: past.at(-1) === from ? past : [...past, from],
        future: [],
        trimProblem: null,
      });
    },
    /** What was typed and could not be used is forgotten. */
    endTrim() {
      typing.current = null;
      update({ trimProblem: null });
    },
    /** `at` is on the timeline; `reach` is how wide an edge is there; `add` keeps what is chosen already. */
    press(at: number, reach: number, zone: Zone, add: boolean) {
      const { clips, many } = now.current;
      if (clips.length === 0) return;
      run(0);
      // The ruler only moves the white line.
      if (zone === 'ruler') return update({ drag: { kind: 'head' }, hover: null, x: held(at, clips) });
      const onClip = zone === 'clips' && at >= 0 && at < totalOf(clips);
      const { index, into, length } = placeAt(at, clips);
      if (add || !onClip) {
        const base = add ? chosen() : [];
        return update({ drag: { kind: 'box', at, to: at, base, index: onClip ? index : null, aims: zone !== 'around', moved: false }, hover: null, many: base, picked: false });
      }
      const edge = Math.min(reach, length / 3);
      const kind = into < edge ? 'start' : length - into < edge ? 'end' : 'clip';
      const group = kind === 'clip' && many.includes(index) ? many : [index];
      const before = group.filter((n) => n < index).reduce((sum, n) => sum + clips[n]!.end - clips[n]!.start, 0);
      update({
        drag: { kind, index, group, at, into: before + into, was: clips, moved: false, to: group[0]!, left: at - before - into },
        hover: null,
        x: held(at, clips),
        picked: true,
        many: group.length > 1 ? many : [],
      });
    },
    /** `slack` is how far the mouse may slip without it being a drag. */
    pull(at: number, slack: number) {
      const { drag, clips } = now.current;
      if (!drag) return;
      if (drag.kind === 'head') return update({ x: held(at, clips) });
      if (!drag.moved && Math.abs(at - drag.at) < slack) return;
      if (drag.kind === 'box') {
        const to = Math.max(0, Math.min(length, at));
        const many = [...new Set([...drag.base, ...touchedBy(drag.at, to, clips)])].sort((a, b) => a - b);
        return update({ drag: { ...drag, moved: true, to }, many });
      }
      const { index, group, was, into } = drag;
      if (drag.kind === 'clip') {
        if (was.length === group.length) return;
        const left = at - into;
        const to = dropPlace(group, left, was);
        const next = moved(group, to, was);
        // Now that they are together, they are chosen where they are.
        const many = group.length > 1 ? range(to, group.length) : [];
        return update({ clips: next, many, drag: { ...drag, moved: true, to, left }, x: held(startOf(to, next) + into, next) });
      }
      const next = stretched(index, drag.kind, at - drag.at, was, length);
      const edge = startOf(drag.kind === 'start' ? index : index + 1, next) - (drag.kind === 'start' ? 0 : 0.05);
      update({ clips: next, drag: { ...drag, moved: true }, x: held(edge, next) });
    },
    release() {
      const { drag, past, x } = now.current;
      if (!drag) return;
      if (drag.kind === 'box') {
        const { base, index, at } = drag;
        if (drag.moved) return choose(now.current.many, { drag: null });
        // A click: on a clip it adds that one or takes it out, beside them it chooses nothing.
        if (index === null) return update({ drag: null, ...(drag.aims && { x: held(at, now.current.clips) }) });
        return choose(base.includes(index) ? base.filter((n) => n !== index) : [...base, index].sort((a, b) => a - b), { drag: null });
      }
      if (drag.kind === 'head') return update({ drag: null });
      if (!drag.moved) return update({ drag: null, many: [] });
      const { group, was, to } = drag;
      if (drag.kind === 'clip' && moved(group, to, was).every((clip, n) => clip === was[n])) return update({ drag: null, clips: was, x: held(x, was) });
      typing.current = null;
      update({
        drag: null,
        past: [...past, was],
        future: [],
        note: drag.kind === 'clip' ? movedNote(group, to) : '已調整長度。',
      });
    },
    /** The mouse passes over, or leaves with null. */
    pass(at: number | null) {
      const { skim, drag, clips, speed, hover } = now.current;
      if (drag || (at === null && hover === null)) return;
      if (at === null || (skim && speed === 0)) update({ hover: at !== null && at < totalOf(clips) ? held(at, clips) : null });
    },
  };
}

export type Editor = ReturnType<typeof useEditor>;

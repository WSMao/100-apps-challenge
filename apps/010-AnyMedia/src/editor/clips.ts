/** The timeline as pure logic: the kept parts of a video, in the order they play, one right after another. */
import type { OutputMode } from '../../shared/api.ts';
import { parseTime, type Segment } from '../../shared/clip.ts';

/** Closer than this to an edge counts as being on it. */
const near = 0.03;
/** The furthest the position goes, so that there is always a picture under it. */
const beforeEnd = 0.05;
/** Dragging an edge leaves at least this much. */
const shortest = 0.5;

export const totalOf = (clips: Segment[]) => clips.reduce((sum, { start, end }) => sum + end - start, 0);

/** Where a clip begins on the timeline. */
export const startOf = (index: number, clips: Segment[]) => totalOf(clips.slice(0, index));

/** The closest position that is on the timeline. */
export const held = (x: number, clips: Segment[]) => Math.max(0, Math.min(totalOf(clips) - beforeEnd, x));

export interface Place {
  index: number;
  /** Seconds into the clip. */
  into: number;
  /** Where the clip begins on the timeline. */
  from: number;
  length: number;
  /** The time in the video. */
  source: number;
}

/** What is at a position. The start of a clip belongs to it, not to the one before. */
export function placeAt(x: number, clips: Segment[]): Place {
  let from = 0;
  for (const [index, { start, end }] of clips.entries()) {
    const length = end - start;
    if (x < from + length - 0.001 || index === clips.length - 1) {
      const into = Math.min(length, Math.max(0, x - from));
      return { index, into, from, length, source: start + into };
    }
    from += length;
  }
  return { index: 0, into: 0, from: 0, length: 0, source: 0 };
}

/** Cutting away what is left of the position, what is right of it, neither, or the whole clip. */
export type CutKind = 'left' | 'right' | 'split' | 'drop';

export type Cut = { clips: Segment[]; x: number; note: string; problem?: never } | { problem: string };

const cutNotes: Record<CutKind, string> = {
  left: '已裁掉左邊，後面的已往前靠攏。',
  right: '已裁掉右邊，後面的已往前靠攏。',
  split: '已分割。點要去掉的那一段，再按刪除。',
  drop: '已刪除這段，後面的已往前靠攏。',
};

export function cutAt(kind: CutKind, x: number, clips: Segment[]): Cut {
  const { index, into, from, length, source } = placeAt(x, clips);
  const clip = clips[index];
  if (!clip) return { problem: '還不知道影片長度，無法剪輯。' };
  if (kind === 'drop' && clips.length === 1) return { problem: '至少要留下一段。' };
  if (kind !== 'drop' && into < near) return { problem: '已經在這一段的開頭了。' };
  if (kind !== 'drop' && length - into < near) return { problem: '已經在這一段的結尾了。' };
  const parts = {
    left: [{ start: source, end: clip.end }],
    right: [{ start: clip.start, end: source }],
    split: [
      { start: clip.start, end: source },
      { start: source, end: clip.end },
    ],
    drop: [],
  }[kind];
  const next = [...clips.slice(0, index), ...parts, ...clips.slice(index + 1)];
  return { clips: next, x: held(kind === 'split' || kind === 'right' ? x : from, next), note: cutNotes[kind] };
}

export function moved(from: number, to: number, clips: Segment[]): Segment[] {
  const next = [...clips];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Which place a clip takes when its left side is dragged to `left`: past the middle of a neighbour, they swap. */
export function dropPlace(index: number, left: number, clips: Segment[]): number {
  const { start, end } = clips[index]!;
  return clips.filter((clip, n) => {
    if (n === index) return false;
    const middle = startOf(n, clips) + (clip.end - clip.start) / 2;
    return middle < (n < index ? left : left + end - start);
  }).length;
}

/** Moves one edge of a clip, no further than the next kept part of the video, so nothing is kept twice. */
export function stretched(index: number, edge: 'start' | 'end', by: number, clips: Segment[], length: number): Segment[] {
  const { start, end } = clips[index]!;
  const least = Math.min(shortest, end - start);
  const low = Math.max(0, ...clips.filter((clip) => clip.end <= start).map((clip) => clip.end));
  const high = Math.min(length, ...clips.filter((clip) => clip.start >= end).map((clip) => clip.start));
  const next =
    edge === 'start'
      ? { start: Math.min(end - least, Math.max(low, start + by)), end }
      : { start, end: Math.max(start + least, Math.min(high, end + by)) };
  return clips.map((clip, n) => (n === index ? next : clip));
}

/** Seconds of the video that are cut off its start and its end. */
export const headOf = (clips: Segment[]) => Math.min(...clips.map(({ start }) => start));
export const tailOf = (clips: Segment[], length: number) => length - Math.max(...clips.map(({ end }) => end));

export type Trimmed = { clips: Segment[]; problem?: never } | { problem: string; clips?: never };

/** Takes the typed number of seconds off the start or the end of the video, or gives back what was taken off. */
export function trimmedTo(side: 'head' | 'tail', text: string, clips: Segment[], length: number): Trimmed {
  const seconds = text.trim() === '' ? 0 : parseTime(text);
  if (seconds === null) return { problem: '請輸入秒數，例如 10 或 2.5。' };
  const [first, last] = [headOf(clips), length - tailOf(clips, length)];
  const next = clips
    .map(({ start, end }) =>
      side === 'head'
        ? { start: start === first ? seconds : Math.max(start, seconds), end }
        : { start, end: end === last ? length - seconds : Math.min(end, length - seconds) },
    )
    .filter(({ start, end }) => end - start > near);
  return next.length > 0 ? { clips: next } : { problem: '去掉的秒數超過影片長度。' };
}

/** The position of the cut before or after, counting the start and the end. */
export function nextCut(way: 1 | -1, x: number, clips: Segment[]): number {
  const cuts = [...clips.map((_, index) => startOf(index, clips)), held(Infinity, clips)];
  const next = way > 0 ? cuts.find((cut) => cut > x + 0.01) : cuts.filter((cut) => cut < x - 0.01).at(-1);
  return next ?? x;
}

const toMs = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** What to download. Empty means the whole video. Parts that simply play on need no cut between them. */
export function segmentsOf(clips: Segment[], length: number, output: OutputMode): Segment[] {
  const segments: Segment[] = [];
  for (const clip of clips) {
    const { start, end } = { start: toMs(clip.start), end: toMs(clip.end) };
    const before = segments.at(-1);
    if (output === 'merged' && before?.end === start) before.end = end;
    else segments.push({ start, end });
  }
  const [only] = segments;
  return segments.length === 1 && only!.start === 0 && only!.end === toMs(length) ? [] : segments;
}

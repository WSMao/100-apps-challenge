/** The segment model: pure logic, shared by the interface and the local service. */
// "90", "1:15", "1:02:05", each with an optional fraction.
const written = /^(?:\d+(?:\.\d+)?|(?:\d+:[0-5]\d|\d+):[0-5]\d(?:\.\d+)?)$/;

/** Seconds for a time typed by hand, or null when it is not one. */
export function parseTime(text: string): number | null {
  // A Chinese input method types a full-width colon.
  const time = text.trim().replaceAll('：', ':');
  if (!written.test(time)) return null;
  const parts = time.split(':').map(Number);
  if (parts.length === 3 && parts[1]! > 59) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/** A wanted part of a video, in seconds from its start. Lists of these keep the order chosen. */
export interface Segment {
  start: number;
  end: number;
}

/** Precise re-encodes to cut at the asked times; fast copies the stream, so the cut lands on keyframes. */
export type CutMode = 'precise' | 'fast';

/** Why a segment cannot be cut from a video of this length (null: unknown), or null when it can. */
export function segmentProblem({ start, end }: Segment, durationSeconds: number | null): string | null {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '請輸入起點與終點。';
  if (start < 0) return '起點不可小於 0。';
  if (end <= start) return '終點必須晚於起點。';
  // The length is shown in whole seconds, so what is shown can be typed.
  if (durationSeconds !== null && (start >= durationSeconds || end > Math.ceil(durationSeconds))) {
    return '超出影片長度。';
  }
  return null;
}

export type TypedSegments = { segments: Segment[]; problem?: never } | { problem: string; segments?: never };

/** What the start and end fields ask for. Both empty means the whole video: an empty list. */
export function typedSegments(startText: string, endText: string, durationSeconds: number | null): TypedSegments {
  if (!startText.trim() && !endText.trim()) return { segments: [] };
  if (!startText.trim() || !endText.trim()) return { problem: '請輸入起點與終點。' };
  const start = parseTime(startText);
  const end = parseTime(endText);
  if (start === null || end === null) return { problem: '時間格式不正確，例如 1:05 或 1:02:03.5。' };
  const problem = segmentProblem({ start, end }, durationSeconds);
  return problem ? { problem } : { segments: [{ start, end }] };
}

export type Trim = { segment: Segment | null; problem?: never } | { problem: string; segment?: never };

/** What is left after taking the given seconds off the start and the end. Null when nothing is taken off. */
export function trimmed(headText: string, tailText: string, durationSeconds: number): Trim {
  const [head, tail] = [headText, tailText].map((text) => (text.trim() === '' ? 0 : parseTime(text)));
  if (head == null || tail == null) return { problem: '請輸入秒數，例如 10 或 2.5。' };
  if (head === 0 && tail === 0) return { segment: null };
  if (head + tail >= durationSeconds) return { problem: '去掉的秒數超過影片長度。' };
  return { segment: { start: head, end: durationSeconds - tail } };
}

export type TypedList = { segments: Segment[]; problems?: never } | { problems: (string | undefined)[]; segments?: never };

/**
 * What the rows of start and end fields ask for, in the order listed. Blank rows ask for nothing.
 * `problems` lines up with the rows.
 */
export function typedSegmentList(rows: { start: string; end: string }[], durationSeconds: number | null): TypedList {
  const typed = rows.map(({ start, end }) => typedSegments(start, end, durationSeconds));
  const problems = typed.map((row) => row.problem);
  if (problems.some(Boolean)) return { problems };
  return { segments: typed.flatMap((row) => row.segments ?? []) };
}

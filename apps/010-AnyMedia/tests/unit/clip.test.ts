import { describe, expect, it } from 'vitest';
import { parseTime, segmentProblem, typedSegmentList, typedSegments, trimmed } from '../../shared/clip.ts';
import { formatTime } from '../../src/formatDuration.ts';

describe('typing a time', () => {
  it.each([
    ['90', 90],
    ['1:15', 75],
    ['1:02:05', 3725],
    ['0:12.5', 12.5],
    ['75.25', 75.25],
    [' 1：05 ', 65],
  ])('reads "%s" as %d seconds', (text, seconds) => {
    expect(parseTime(text)).toBe(seconds);
  });

  it.each(['', 'abc', '-5', '1:60', '1:60:00', '1:5', '1::05', '1:02:03:04', '12.', 'Infinity', '1e3'])(
    'does not accept "%s"',
    (text) => {
      expect(parseTime(text)).toBeNull();
    },
  );
});

describe('showing a marked time', () => {
  it.each([
    [0, '0:00'],
    [75, '1:15'],
    [3725, '1:02:05'],
    [12.3456, '0:12.346'],
    [59.9999, '1:00'],
    [9.5, '0:09.5'],
  ])('writes %d as %s, which reads back the same', (seconds, text) => {
    expect(formatTime(seconds)).toBe(text);
    expect(parseTime(text)).toBeCloseTo(seconds, 3);
  });
});

describe('what a segment may not do', () => {
  it('accepts one inside the video, up to its very end', () => {
    expect(segmentProblem({ start: 0, end: 30 }, 30)).toBeNull();
  });

  it('accepts the shown length when the site gives a fraction of a second', () => {
    expect(segmentProblem({ start: 0, end: 31 }, 30.6)).toBeNull();
  });

  it.each([
    [{ start: 10, end: 5 }, 30, '終點必須晚於起點'],
    [{ start: 10, end: 10 }, 30, '終點必須晚於起點'],
    [{ start: -1, end: 5 }, 30, '起點不可小於 0'],
    [{ start: 5, end: 31 }, 30, '超出影片長度'],
    [{ start: 30, end: 30.5 }, 30.6, null],
    [{ start: 30, end: 31 }, 30, '超出影片長度'],
    [{ start: Number.NaN, end: 5 }, 30, '請輸入'],
  ])('%j of a %d second video: %s', (segment, duration, problem) => {
    if (problem === null) expect(segmentProblem(segment, duration)).toBeNull();
    else expect(segmentProblem(segment, duration)).toContain(problem);
  });

  it('only checks the order when the length is unknown', () => {
    expect(segmentProblem({ start: 500, end: 900 }, null)).toBeNull();
    expect(segmentProblem({ start: 9, end: 3 }, null)).toContain('終點必須晚於起點');
  });
});

describe('turning the two typed fields into what to download', () => {
  it('means the whole video when both are empty', () => {
    expect(typedSegments('', ' ', 30)).toEqual({ segments: [] });
  });

  it('gives one segment in a list', () => {
    expect(typedSegments('0:05', '0:12.5', 30)).toEqual({ segments: [{ start: 5, end: 12.5 }] });
  });

  it.each([
    ['0:05', '', '請輸入起點與終點'],
    ['', '0:05', '請輸入起點與終點'],
    ['5 sec', '0:12', '時間格式'],
    ['0:12', '0:05', '終點必須晚於起點'],
    ['0:05', '0:31', '超出影片長度'],
  ])('says why "%s" to "%s" cannot be downloaded', (start, end, problem) => {
    expect(typedSegments(start, end, 30)).toEqual({ problem: expect.stringContaining(problem) });
  });
});

describe('turning a list of typed segments into what to download', () => {
  const row = (start: string, end: string) => ({ start, end });

  it('keeps them in the order listed, not the order in the video', () => {
    expect(typedSegmentList([row('0:20', '0:25'), row('0:05', '0:12')], 30)).toEqual({
      segments: [{ start: 20, end: 25 }, { start: 5, end: 12 }],
    });
  });

  it('means the whole video when nothing is typed', () => {
    expect(typedSegmentList([row('', ''), row(' ', '')], 30)).toEqual({ segments: [] });
  });

  it('leaves out a row left blank', () => {
    expect(typedSegmentList([row('0:05', '0:12'), row('', '')], 30)).toEqual({ segments: [{ start: 5, end: 12 }] });
  });

  it('says which rows cannot be downloaded, and why', () => {
    expect(typedSegmentList([row('0:05', '0:12'), row('0:12', '0:05'), row('0:05', '')], 30)).toEqual({
      problems: [undefined, expect.stringContaining('終點必須晚於起點'), expect.stringContaining('請輸入起點與終點')],
    });
  });
});

describe('taking seconds off the start and the end', () => {
  it.each([
    ['', '', null],
    ['0', '', null],
    ['10', '', { start: 10, end: 100 }],
    ['', '2.5', { start: 0, end: 97.5 }],
    ['1:05', '5', { start: 65, end: 95 }],
  ])('%j and %j leave %j', (head, tail, segment) => expect(trimmed(head, tail, 100)).toEqual({ segment }));

  it.each([['x', ''], ['', '-3'], ['60', '40'], ['200', '']])('refuses %j and %j', (head, tail) =>
    expect(trimmed(head, tail, 100).problem).toBeTruthy(),
  );
});

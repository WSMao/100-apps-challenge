/** What is put around the title to name a saved file. */
export interface FileNameStyle {
  prefix: string;
  /** Takes the place of the video's own title. Empty to keep that. */
  title: string;
  suffix: string;
  /** Whether the name starts with the day it was downloaded, as 2026-12-24. */
  date: boolean;
  /** Whether the name ends with a number that goes up by one with every download. */
  number: boolean;
}

export const plainFileName: FileNameStyle = { prefix: '', title: '', suffix: '', date: false, number: false };

export const maxAffixLength = 20;
export const maxTitleLength = 100;

/** File systems stop at 255 bytes; this leaves room for a segment number, a copy number and `.mp4`. */
const maxStemBytes = 225;

/** What is wrong with text to be put in a file name, or null. */
export function affixProblem(text: string, maxLength = maxAffixLength): string | null {
  if (text.length > maxLength) return `最多 ${maxLength} 個字。`;
  // A slash would mean a folder, and Finder shows a colon as one.
  if (/[/\\:*?"<>|\u0000-\u001f\u007f]/.test(text)) return '不能包含 / \\ : * ? " < > | 這些符號。';
  return null;
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** A title typed by hand as part of a file name. Symbols that cannot be in one become their look-alikes, as yt-dlp does. */
export function titleInFileName(title: string): string {
  const alike: Record<string, string> = { '/': '⧸', '\\': '⧹', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜' };
  return title
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/[/\\:*?"<>|]/g, (symbol) => alike[symbol]!)
    .trim()
    // Finder hides names that start with a dot.
    .replace(/^\./, '_');
}

/** The name for a video called `title`, without its extension. `next` is its number, if it gets one. A title too long to fit loses its end. */
export function styledName(title: string, { prefix, title: ownTitle, suffix, date, number }: FileNameStyle, now: Date, next: number): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = date ? `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ` : '';
  const end = number ? `${suffix} ${next}` : suffix;
  const room = maxStemBytes - bytes(day + prefix + end);
  let kept = '';
  let used = 0;
  for (const character of ownTitle.trim() || title) {
    used += bytes(character);
    if (used > room) break;
    kept += character;
  }
  return day + prefix + kept + end;
}

export function isFileNameStyle(value: unknown): value is FileNameStyle {
  const { prefix, title, suffix, date, number } = (value ?? {}) as Partial<Record<keyof FileNameStyle, unknown>>;
  const affixes = [prefix, suffix].every((text) => typeof text === 'string' && affixProblem(text) === null);
  if (typeof title !== 'string' || affixProblem(title, maxTitleLength) !== null) return false;
  return affixes && typeof date === 'boolean' && typeof number === 'boolean';
}

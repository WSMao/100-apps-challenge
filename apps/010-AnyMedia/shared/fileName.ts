/** What is put around the title to name a saved file. */
export interface FileNameStyle {
  prefix: string;
  suffix: string;
  /** Whether the name starts with the day it was downloaded, as 2026-12-24. */
  date: boolean;
}

export const plainFileName: FileNameStyle = { prefix: '', suffix: '', date: false };

export const maxAffixLength = 20;

/** File systems stop at 255 bytes; this leaves room for a segment number, a copy number and `.mp4`. */
const maxStemBytes = 225;

/** What is wrong with text to be put in a file name, or null. */
export function affixProblem(text: string): string | null {
  if (text.length > maxAffixLength) return `最多 ${maxAffixLength} 個字。`;
  // A slash would mean a folder, and Finder shows a colon as one.
  if (/[/\\:*?"<>|\u0000-\u001f\u007f]/.test(text)) return '不能包含 / \\ : * ? " < > | 這些符號。';
  return null;
}

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** The name for a video called `title`, without its extension. A title too long to fit loses its end. */
export function styledName(title: string, { prefix, suffix, date }: FileNameStyle, now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = date ? `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ` : '';
  const room = maxStemBytes - bytes(day + prefix + suffix);
  let kept = '';
  let used = 0;
  for (const character of title) {
    used += bytes(character);
    if (used > room) break;
    kept += character;
  }
  return day + prefix + kept + suffix;
}

export function isFileNameStyle(value: unknown): value is FileNameStyle {
  const { prefix, suffix, date } = (value ?? {}) as Partial<Record<keyof FileNameStyle, unknown>>;
  return [prefix, suffix].every((text) => typeof text === 'string' && affixProblem(text) === null) && typeof date === 'boolean';
}

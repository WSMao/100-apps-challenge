/** Physical keys that stand for the same character whatever the input method types. */
const PHYSICAL: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Equal: '=',
  Minus: '-',
};

/**
 * The key pressed, lower case, read from where it sits on the keyboard where that
 * is known: with a Chinese input method on, `[` types 【 and a letter may start a
 * composition, yet the shortcut is still meant.
 */
export function keyOf(event: KeyboardEvent): string {
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter) return letter[1].toLowerCase();
  const digit = /^Digit(\d)$/.exec(event.code);
  if (digit) return digit[1];
  return PHYSICAL[event.code] ?? event.key.toLowerCase();
}

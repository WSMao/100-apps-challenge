/**
 * The name to save under. `rule` may hold `{date}`, `{time}` and `{n}` (a serial number);
 * the result never matches one of the `existing` names.
 */
export function fileName(
  rule: string,
  now: Date,
  existing: readonly string[],
  extension: string,
): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const time = `${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
  const stem = rule
    .replaceAll('{date}', date)
    .replaceAll('{time}', time)
    .replace(/[/\\:*?"<>|]/g, '-');
  const serial = stem.includes('{n}');
  // macOS and Windows file names ignore letter case.
  const taken = new Set(existing.map((name) => name.toLowerCase()));

  for (let n = 1; ; n++) {
    const numbered = serial ? stem.replaceAll('{n}', String(n)) : stem;
    const name = `${serial || n === 1 ? numbered : `${numbered} (${n})`}.${extension}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

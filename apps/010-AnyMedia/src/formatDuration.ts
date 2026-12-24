/** 3725 → "1:02:05", 75 → "1:15". */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  const tail = two(total % 60);
  return hours > 0 ? `${hours}:${two(minutes)}:${tail}` : `${minutes}:${tail}`;
}

/** 12.3456 → "0:12.346": a marked time, which `parseTime` reads back to the millisecond. */
export function formatTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const fraction = ms % 1000 ? String((ms % 1000) / 1000).slice(1) : '';
  return formatDuration(Math.floor(ms / 1000)) + fraction;
}

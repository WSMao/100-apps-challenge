/**
 * Destroys the detail in a region of a canvas. Both ways keep nothing but the average of
 * each block, so what was there cannot be worked back out of the output.
 */
import type { Point } from './document';

export type Redaction = 'mosaic' | 'blur';

/** Where a pixel takes its colour from: `mix` of the way from cell `low` to cell `high`. */
interface Sample {
  readonly low: number;
  readonly high: number;
  readonly mix: number;
}

/** `length` pixels in equal cells of at least `size`, so no thin one is left over. */
function cellsOf(length: number, size: number) {
  const count = Math.max(1, Math.floor(length / size));
  return Array.from({ length: count }, (_, i) => ({
    start: Math.round((i * length) / count),
    end: Math.round(((i + 1) * length) / count),
  }));
}

type Cells = ReturnType<typeof cellsOf>;

/** A mosaic pixel takes its own cell; a blurred one blends the two nearest cell centres. */
function samples(cells: Cells, kind: Redaction): Sample[] {
  const centre = (i: number) => (cells[i].start + cells[i].end) / 2;
  return cells.flatMap(({ start, end }, cell) =>
    Array.from({ length: end - start }, (_, offset) => {
      const at = start + offset + 0.5;
      const low = kind === 'blur' && at < centre(cell) ? cell - 1 : cell;
      if (kind === 'mosaic' || low < 0 || low === cells.length - 1) {
        return { low: cell, high: cell, mix: 0 };
      }
      return { low, high: low + 1, mix: (at - centre(low)) / (centre(low + 1) - centre(low)) };
    }),
  );
}

/** Takes in every pixel the region touches. */
export function redact(
  context: CanvasRenderingContext2D,
  kind: Redaction,
  from: Point,
  to: Point,
  strength: number,
): void {
  const { width: maxX, height: maxY } = context.canvas;
  const left = Math.max(0, Math.floor(Math.min(from.x, to.x)));
  const top = Math.max(0, Math.floor(Math.min(from.y, to.y)));
  const width = Math.min(maxX, Math.ceil(Math.max(from.x, to.x))) - left;
  const height = Math.min(maxY, Math.ceil(Math.max(from.y, to.y))) - top;
  if (width <= 0 || height <= 0) return;

  const pixels = context.getImageData(left, top, width, height);
  const columns = cellsOf(width, strength);
  const rows = cellsOf(height, strength);
  const averages = rows.map((row) =>
    columns.map((column) => {
      const sum = [0, 0, 0, 0];
      for (let y = row.start; y < row.end; y++) {
        for (let x = column.start; x < column.end; x++) {
          for (let c = 0; c < 4; c++) sum[c] += pixels.data[(y * width + x) * 4 + c];
        }
      }
      const count = (row.end - row.start) * (column.end - column.start);
      return sum.map((total) => total / count);
    }),
  );

  const across = samples(columns, kind);
  samples(rows, kind).forEach((v, y) => {
    across.forEach((h, x) => {
      for (let c = 0; c < 4; c++) {
        const upper = averages[v.low][h.low][c] * (1 - h.mix) + averages[v.low][h.high][c] * h.mix;
        const lower = averages[v.high][h.low][c] * (1 - h.mix) + averages[v.high][h.high][c] * h.mix;
        pixels.data[(y * width + x) * 4 + c] = upper * (1 - v.mix) + lower * v.mix;
      }
    });
  });
  context.putImageData(pixels, left, top);
}

import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';
import { useCanvasFactory, type CanvasFactory } from './canvas';
import { apply, composite, createDocument } from './document';

it('composites on a 2D context from the canvas factory, at the base size', () => {
  const factory = vi.fn<CanvasFactory>(
    (width, height) =>
      createCanvas(width, height).getContext('2d') as unknown as CanvasRenderingContext2D,
  );
  const previous = useCanvasFactory(factory);
  const base = { width: 30, height: 20, data: new Uint8ClampedArray(30 * 20 * 4) };
  const style = { color: '#ff0000', width: 4, fontSize: 24 };
  const annotation = { kind: 'line', style, from: { x: 0, y: 10 }, to: { x: 30, y: 10 } } as const;

  composite(apply(createDocument(base), { type: 'add', annotation }));
  useCanvasFactory(previous);

  expect(factory).toHaveBeenCalledWith(30, 20);
});

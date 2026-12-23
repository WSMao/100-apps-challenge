/** jsdom has no 2D context, so tests composite on a real Skia canvas instead. */
import { createCanvas } from '@napi-rs/canvas';
import { useCanvasFactory } from '../annotation/canvas';

useCanvasFactory(
  (width, height) =>
    createCanvas(width, height).getContext('2d') as unknown as CanvasRenderingContext2D,
);

import { useEffect, useRef } from 'react';
import type { PixelImage } from '../ipc/pixels';
import type { Point } from '../overlay/selection';
import { paint } from './paint';
import './magnifier.css';

/** The square of pixels `radius` around one pixel; transparent outside the image. */
export function neighbourhood(image: PixelImage, pixel: Point, radius: number): PixelImage {
  const size = radius * 2 + 1;
  const data = new Uint8ClampedArray(size * size * 4);
  const left = pixel.x - radius;
  const from = Math.max(left, 0);
  const to = Math.min(left + size, image.width);
  for (let row = 0; row < size; row++) {
    const y = pixel.y - radius + row;
    if (y < 0 || y >= image.height || from >= to) continue;
    const source = image.data.subarray((y * image.width + from) * 4, (y * image.width + to) * 4);
    data.set(source, (row * size + from - left) * 4);
  }
  return { width: size, height: size, data };
}

interface Props {
  image: PixelImage;
  /** The image pixel in the middle of the view. */
  pixel: Point;
  /** How many pixels are shown on each side of it. */
  radius?: number;
  /** CSS pixels per image pixel. */
  zoom?: number;
}

/** An enlarged pixel grid around one pixel, with its coordinate. */
export function Magnifier({ image, pixel, radius = 7, zoom = 8 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const side = (radius * 2 + 1) * zoom;

  useEffect(() => {
    if (canvas.current) paint(canvas.current, neighbourhood(image, pixel, radius));
  }, [image, pixel.x, pixel.y, radius]);

  return (
    <div className="magnifier">
      <div className="magnifier-view" style={{ width: side, height: side }}>
        <canvas ref={canvas} />
        <div className="magnifier-grid" style={{ backgroundSize: `${zoom}px ${zoom}px` }} />
        <div
          className="magnifier-center"
          style={{ left: radius * zoom, top: radius * zoom, width: zoom, height: zoom }}
        />
      </div>
      <div className="magnifier-coordinates">
        {pixel.x}, {pixel.y}
      </div>
    </div>
  );
}

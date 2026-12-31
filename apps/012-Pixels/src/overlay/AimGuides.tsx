import type { PixelImage } from '../ipc/pixels';
import { loupeTransform } from '../ui/loupe';
import { Magnifier } from '../ui/Magnifier';
import { percent } from './placement';
import type { PixelRect, Point } from './selection';

interface Props {
  frame: PixelImage;
  /** The image pixel aimed at. */
  at: Point;
  /** The selection so far, whose size is shown. */
  picked: PixelRect | null;
}

/** The crosshair lines and magnifier of a region selection. */
export function AimGuides({ frame, at, picked }: Props) {
  const left = percent(at.x, frame.width);
  const top = percent(at.y, frame.height);
  return (
    <>
      <div className="guide guide-vertical" data-testid="guide-vertical" style={{ left }} />
      <div className="guide guide-horizontal" data-testid="guide-horizontal" style={{ top }} />
      <div className="loupe" style={{ left, top, transform: loupeTransform(at, frame) }}>
        <Magnifier image={frame} pixel={at} />
        {picked && (
          <div className="selection-size">
            {picked.width} × {picked.height}
          </div>
        )}
      </div>
    </>
  );
}

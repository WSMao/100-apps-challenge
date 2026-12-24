import { useEffect, useState } from 'react';
import type { PixelsApi } from '../ipc/pixels';
import type { PixelRect, Point } from './selection';

/** The window under `point`, for picking one; `null` while `point` is. */
export function useWindowUnder(api: PixelsApi, point: Point | null) {
  const [found, setFound] = useState<PixelRect | null>(null);

  useEffect(() => {
    if (!point) return setFound(null);
    let stale = false;
    void api.windowAt(point).then((window) => {
      if (!stale) setFound(window);
    });
    return () => {
      stale = true;
    };
  }, [api, point]);

  return point && found;
}

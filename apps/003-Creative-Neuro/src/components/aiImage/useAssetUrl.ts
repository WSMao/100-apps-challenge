/**
 * The displayable URL of an Asset (IndexedDB, ADR-0003), for overlays and dialogs that show an image
 * other than the Image's own `assetId` (spec #252, #288). Null until it resolves.
 * Path: src/components/aiImage/useAssetUrl.ts
 */
import { useEffect, useState } from 'react';
import { resolveImageSource } from '../../utils/imageImport.ts';

export function useAssetUrl(assetId: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    if (assetId) {
      void resolveImageSource({ assetId })
        .then((resolved) => !cancelled && setUrl(resolved))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [assetId]);
  return url;
}

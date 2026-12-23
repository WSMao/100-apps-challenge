import { useEffect, useRef, useState } from 'react';
import { createDocument, type AnnotationDocument } from '../annotation/document';
import type { PixelsApi } from '../ipc/pixels';
import { paint } from '../ui/paint';
import { ScreenPermissionGuide } from './ScreenPermissionGuide';

export function Editor({ api }: { api: PixelsApi }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [current, setCurrent] = useState<AnnotationDocument | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const [needsPermission, setNeedsPermission] = useState(false);

  useEffect(() => {
    async function load() {
      const image = await api.capturedImage();
      if (!image) return;
      setCurrent(createDocument(image));
      setFailure(null);
      setNeedsPermission(false);
    }
    const subscriptions = [
      api.onCaptureCompleted(load),
      api.onCaptureFailed(setFailure),
      api.onScreenPermissionRequired(() => setNeedsPermission(true)),
    ];
    void load();
    return () => {
      for (const subscription of subscriptions) void subscription.then((stop) => stop());
    };
  }, [api]);

  useEffect(() => {
    if (current && canvas.current) paint(canvas.current, current.base);
  }, [current]);

  return (
    <main className="editor">
      {failure && <p role="alert">截圖失敗：{failure}</p>}
      {needsPermission && (
        <ScreenPermissionGuide onOpenSettings={() => void api.openScreenRecordingSettings()} />
      )}
      {current ? (
        <canvas ref={canvas} aria-label="截圖" />
      ) : (
        !needsPermission && <p>尚無截圖</p>
      )}
    </main>
  );
}

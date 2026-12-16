/**
 * Side-by-side preview of an Image and what it was converted to (#305, spec #253): the original on the left, the
 * converted result on the right, edited with the real focus editors (#310), with Confirm and Cancel underneath.
 * Path: src/components/imageToGraphic/ConvertPreviewDialog.tsx
 *
 * The result is a temporary Diagram / MindMap node in the store (`openTemporaryPreview`; no Page, Undo recording paused,
 * never saved), edited by `DiagramDocumentFocusWorkspace` / `MindMapFocusModal` in their `embedded` form.
 * - Confirm: the EDITED result replaces the Image (one Undo step); refused while the Image is locked.
 * - Cancel: deletes the temporary node and drops the conversion; the Image is as it was.
 * - Close (X): deletes the temporary node (edits are lost) but keeps the conversion, so it can be previewed again fresh.
 * Mounted once in App; opened with `openConvertPreview` (convertPreviewState.ts).
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import { useMessages } from '../../i18n/index.ts';
import { imageLockReason, PAGE_SCOPE } from '../../aiImages/index.ts';
import { discardConversionJob, openTemporaryPreview, useConversionJob, type TemporaryPreview } from '../../imageToGraphic/index.ts';
import { useAssetUrl } from '../aiImage/useAssetUrl.ts';
import { DiagramDocumentFocusWorkspace } from '../diagram/DiagramDocumentFocusWorkspace.tsx';
import { MindMapFocusModal } from '../mindmap/MindMapFocusModal.tsx';
import { closeConvertPreview, useConvertPreviewTarget } from './convertPreviewState.ts';

export const ConvertPreviewDialog: React.FC = () => {
  const imageId = useConvertPreviewTarget();
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const node = useProjectStore((s) => (imageId ? s.nodes[imageId] : undefined));
  const locked = useProjectStore((s) => (imageId ? imageLockReason(s, PAGE_SCOPE, imageId) !== null : false));
  const job = useConversionJob(imageId ?? '');
  const originalUrl = useAssetUrl(node?.data.assetId);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<TemporaryPreview | null>(null);
  const liveNode = useProjectStore((s) => (preview ? s.nodes[preview.id] : undefined));
  const previewRef = useRef<TemporaryPreview | null>(null);
  const result = job?.status === 'converted' ? job.result : null;
  // The result as first converted: the temporary node is made once per Image, not on every store change.
  const resultRef = useRef(result);
  resultRef.current = result;
  const hasResult = result !== null;

  // Nothing left to preview (Image deleted, undone, or the conversion dropped elsewhere).
  const stale = Boolean(imageId) && (!node || job?.status !== 'converted');
  useEffect(() => {
    if (stale) closeConvertPreview();
  }, [stale]);
  useEffect(() => setError(null), [imageId]);

  // The temporary node lives exactly as long as the open preview (Cancel, Close and unmount all delete it).
  useEffect(() => {
    const first = resultRef.current;
    if (!imageId || !hasResult || !first) return;
    const opened = openTemporaryPreview(useProjectStore, first);
    previewRef.current = opened;
    if (opened.kind === 'mindmap') useProjectStore.getState().setFocusedMindMapId(opened.id);
    setPreview(opened);
    return () => {
      opened.discard();
      if (previewRef.current === opened) previewRef.current = null;
      setPreview(null);
    };
  }, [imageId, hasResult]);

  // The mind map editor's own exit (and anything else that unfocuses it) must not leave the pane empty.
  const focusedMindMapId = useProjectStore((s) => s.focusedMindMapId);
  useEffect(() => {
    if (preview?.kind === 'mindmap' && focusedMindMapId !== preview.id && useProjectStore.getState().nodes[preview.id]) {
      useProjectStore.getState().setFocusedMindMapId(preview.id);
    }
  }, [preview, focusedMindMapId]);

  useEffect(() => {
    if (!imageId) return;
    const listener = (event: KeyboardEvent) => {
      // Undo / Redo belong to the canvas, not to this preview: its edits are outside the Undo history.
      if ((event.metaKey || event.ctrlKey) && ['z', 'y'].includes(event.key.toLowerCase())) {
        const inText = (event.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"], .cm-editor');
        if (!inText) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      if (event.key !== 'Escape') return;
      // Esc belongs to the editors first (leave text editing, connect mode...); only a bare Esc closes.
      if (document.activeElement && (document.activeElement as HTMLElement).closest?.('input, textarea, [contenteditable="true"], .cm-editor')) return;
      if (useProjectStore.getState().toolMode !== 'select') return;
      event.preventDefault();
      event.stopPropagation();
      closeConvertPreview();
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [imageId]);

  if (!imageId || !node || job?.status !== 'converted') return null;

  const confirm = () => {
    if (!preview) return;
    const outcome = preview.confirm(imageId);
    if (outcome.ok) closeConvertPreview();
    else setError(outcome.locked ? m.aiImageConvert.lockedNotice : m.aiImageConvert.errors.failed);
  };
  const cancel = () => {
    discardConversionJob(imageId);
    closeConvertPreview();
  };
  const button = 'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';
  const paneBox = `flex min-h-0 flex-1 items-center justify-center rounded-xl border ${isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'}`;
  const caption = `mb-2 text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`;

  return (
    <div
      className="fixed inset-0 z-[1000100] bg-slate-950/60 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="convert-preview-title"
      data-testid="convert-preview-dialog"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className={`absolute inset-4 flex flex-col rounded-2xl p-5 shadow-2xl ${isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'}`}>
        <div className="flex items-center justify-between">
          <h2 id="convert-preview-title" className="text-base font-semibold">
            {m.aiImageConvert.dialogTitle}
          </h2>
          <button
            type="button"
            onClick={closeConvertPreview}
            title={m.aiImageConvert.close}
            aria-label={m.aiImageConvert.close}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="convert-preview-close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-4 flex min-h-0 flex-1 gap-4">
          <figure className="flex min-w-0 flex-[2] flex-col">
            <figcaption className={caption}>{m.aiImageConvert.original}</figcaption>
            <div className={paneBox}>
              {originalUrl && <img src={originalUrl} alt={m.aiImageConvert.original} draggable={false} className="max-h-full max-w-full object-contain" data-testid="convert-preview-original" />}
            </div>
          </figure>
          <figure className="flex min-w-0 flex-[5] flex-col">
            <figcaption className={caption}>
              {m.aiImageConvert.result} <span className="font-normal opacity-70">{m.aiImageConvert.resultHint}</span>
            </figcaption>
            <div className={`flex min-h-0 flex-1 overflow-hidden rounded-xl border ${isDark ? 'border-slate-700' : 'border-slate-200'}`} data-testid="convert-preview-result">
              {preview && liveNode && (
                preview.kind === 'mindmap' ? (
                  <MindMapFocusModal embedded />
                ) : (
                  <DiagramDocumentFocusWorkspace embedded node={liveNode} diagramPath={[preview.id]} onClose={() => {}} />
                )
              )}
            </div>
          </figure>
        </div>
        {(locked || error) && (
          <p className="mt-3 text-xs text-amber-600" role="alert" data-testid="convert-preview-notice">
            {error ?? m.aiImageConvert.lockedNotice}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={cancel} className={`${button} ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`} data-testid="convert-preview-cancel">
            {m.aiImageConvert.discard}
          </button>
          <button type="button" disabled={locked} onClick={confirm} className={`${button} bg-indigo-600 hover:bg-indigo-500 text-white`} data-testid="convert-preview-confirm">
            <Check className="w-4 h-4" />
            {m.aiImageConvert.confirm}
          </button>
        </div>
      </div>
    </div>
  );
};

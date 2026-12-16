/**
 * Side-by-side compare of an Image's original and its pending new image (spec #252, #288): both shown whole,
 * with "Use new image" and "Discard new image" underneath; closing decides nothing. Shared by every scope
 * (Page, Diagram, MindMap): it only needs the Image's scope and id.
 * Path: src/components/aiImage/CompareImagesDialog.tsx
 *
 * Mounted once in App; opened with `openCompareImagesDialog` (pendingImageDialogState.ts).
 */
import React, { useEffect } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import { useMessages } from '../../i18n/index.ts';
import { chooseNewImage, discardPendingImage, getImageNode, imageLockReason } from '../../aiImages/index.ts';
import { useAssetUrl } from './useAssetUrl.ts';
import { closeCompareImagesDialog, useCompareImagesTarget } from './pendingImageDialogState.ts';

export const CompareImagesDialog: React.FC = () => {
  const target = useCompareImagesTarget();
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const node = useProjectStore((s) => (target ? getImageNode(s, target.scope, target.nodeId) : undefined));
  const locked = useProjectStore((s) => (target ? imageLockReason(s, target.scope, target.nodeId) !== null : false));
  const pending = node?.data.pendingImage;
  const originalUrl = useAssetUrl(node?.data.assetId);
  const pendingUrl = useAssetUrl(pending?.assetId);

  // The Image lost its pending image (undo, deleted, decided elsewhere): nothing left to compare.
  const stale = Boolean(target) && !pending;
  useEffect(() => {
    if (stale) closeCompareImagesDialog();
  }, [stale]);

  useEffect(() => {
    if (!target) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeCompareImagesDialog();
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [target]);

  if (!target || !node || !pending) return null;

  const decide = (action: typeof chooseNewImage) => {
    if (action(useProjectStore, target.scope, target.nodeId).ok) closeCompareImagesDialog();
  };
  const button = 'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';
  const pane = (testId: string, label: string, url: string | null, size: string) => (
    <figure className="min-w-0 flex-1">
      <figcaption className={`mb-2 text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
        {label} <span className="font-normal opacity-70">{size}</span>
      </figcaption>
      <div className={`flex h-[min(52vh,520px)] items-center justify-center rounded-xl border ${isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-slate-50'}`}>
        {url && <img src={url} alt={label} draggable={false} className="max-h-full max-w-full object-contain" data-testid={testId} />}
      </div>
    </figure>
  );

  return (
    <div
      className="fixed inset-0 z-[1000100] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-images-title"
      data-testid="compare-images-dialog"
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className={`w-[min(1000px,calc(100%-32px))] rounded-2xl p-6 shadow-2xl ${isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'}`}>
        <div className="flex items-center justify-between">
          <h2 id="compare-images-title" className="text-base font-semibold">
            {m.aiImagePending.compareDialogTitle}
          </h2>
          <button
            type="button"
            onClick={closeCompareImagesDialog}
            title={m.aiImagePending.close}
            aria-label={m.aiImagePending.close}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="compare-images-close-x"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-4 flex gap-4">
          {pane('compare-images-original', m.aiImagePending.original, originalUrl, `${node.data.naturalWidth ?? '?'}×${node.data.naturalHeight ?? '?'}`)}
          {pane('compare-images-new', m.aiImagePending.newImage, pendingUrl, `${pending.naturalWidth}×${pending.naturalHeight}`)}
        </div>
        {locked && (
          <p className="mt-3 text-xs text-amber-600" data-testid="compare-images-locked">
            {m.aiImagePending.lockedNotice}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={closeCompareImagesDialog}
            className={`${button} ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="compare-images-close"
          >
            {m.aiImagePending.close}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => decide(discardPendingImage)}
            className={`${button} ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`}
            data-testid="compare-images-discard"
          >
            <Trash2 className="w-4 h-4" />
            {m.aiImagePending.discardNew}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => decide(chooseNewImage)}
            className={`${button} bg-indigo-600 hover:bg-indigo-500 text-white`}
            data-testid="compare-images-choose"
          >
            <Check className="w-4 h-4" />
            {m.aiImagePending.chooseNew}
          </button>
        </div>
      </div>
    </div>
  );
};

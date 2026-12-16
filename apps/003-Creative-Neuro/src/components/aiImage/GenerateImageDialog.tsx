/**
 * The generate-image dialog (spec #252, #292): a description, an aspect ratio and a style; "Generate" puts
 * the image on the Page as an `Image` (one Undo step). While generating it shows progress and can be
 * cancelled; when done it shows a done mark. Errors are shown here and the canvas stays unchanged.
 * Path: src/components/aiImage/GenerateImageDialog.tsx
 *
 * Mounted once in App; opened with `openGenerateImageDialog(target)` (generateImageDialogState.ts).
 */
import React, { useEffect, useRef, useState } from 'react';
import { CircleCheck, Loader2, Sparkles, X } from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import { useMessages } from '../../i18n/index.ts';
import { getImageService } from '../../ai/aiServices.ts';
import {
  DEFAULT_IMAGE_ASPECT_RATIO,
  DEFAULT_IMAGE_STYLE,
  IMAGE_ASPECT_RATIOS,
  IMAGE_STYLES,
  type ImageAspectRatio,
  type ImageGenerationRequest,
  type ImageStyle,
} from '../../ai/image/index.ts';
import { generateImageIntoNode, generateImageOntoPage, type GeneratedImagePlacement } from '../../aiImages/index.ts';
import { getVisiblePageArea, revealPageObjects } from '../canvas/visiblePageArea.ts';
import { imageHasPicture, requestGenerateIntoImage } from './generateIntoImageAction.ts';
import { aiImageErrorNotice } from './aiImageErrorNotice.ts';
import { closeGenerateImageDialog, useGenerateImageTarget, type GenerateImageTarget } from './generateImageDialogState.ts';
import type { AiChatEndNotice } from '../aiChat/aiChatEndNotice.ts';

type Phase = { kind: 'idle' } | { kind: 'generating' } | { kind: 'done' } | { kind: 'error'; notice: AiChatEndNotice };

/** Width / height of each ratio's little preview box, in px. */
const RATIO_PREVIEW: Record<ImageAspectRatio, { width: number; height: number }> = {
  '1:1': { width: 14, height: 14 },
  '16:9': { width: 20, height: 11 },
  '9:16': { width: 11, height: 20 },
  '4:3': { width: 18, height: 13.5 },
};

function placementFor(target: GenerateImageTarget): GeneratedImagePlacement {
  return target.position ? { position: target.position } : { visibleArea: getVisiblePageArea() };
}

export const GenerateImageDialog: React.FC = () => {
  const target = useGenerateImageTarget();
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  // The settings stay between openings within a session.
  const [prompt, setPrompt] = useState('');
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>(DEFAULT_IMAGE_ASPECT_RATIO);
  const [style, setStyle] = useState<ImageStyle>(DEFAULT_IMAGE_STYLE);
  const [transparent, setTransparent] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const running = useRef<AbortController | null>(null);

  // A new opening starts fresh (keeping the settings); closing cancels a generation still running.
  useEffect(() => {
    setPhase({ kind: 'idle' });
    return () => {
      running.current?.abort();
      running.current = null;
    };
  }, [target]);

  // Escape cancels a running generation, otherwise closes, wherever the focus is (a button that just
  // disappeared leaves it on the page). Captured first, so it is not also a canvas shortcut.
  const onEscape = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!target) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onEscape.current();
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [target]);

  if (!target) return null;

  const generating = phase.kind === 'generating';
  const canSubmit = prompt.trim().length > 0 && !generating;

  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setPhase({ kind: 'idle' });
  };

  const close = () => {
    cancel();
    closeGenerateImageDialog();
  };

  onEscape.current = () => (phase.kind === 'generating' ? cancel() : close());

  const submit = async () => {
    if (!canSubmit) return;
    const request: ImageGenerationRequest = { prompt: prompt.trim(), aspectRatio, style, ...(transparent ? { transparent: true } : {}) };
    // An Image that already shows a picture gets the result as a pending new image, run like regenerate (overlay, Compare).
    if (target.image && imageHasPicture(target.image.scope, target.image.nodeId)) {
      const { scope, nodeId } = target.image;
      closeGenerateImageDialog();
      await requestGenerateIntoImage(scope, nodeId, request);
      return;
    }
    const controller = new AbortController();
    running.current?.abort();
    running.current = controller;
    setPhase({ kind: 'generating' });
    // #291: into an Image inside a Diagram or MindMap, or a new Image on the Page
    const outcome = target.image
      ? await generateImageIntoNode({
          service: getImageService(),
          store: useProjectStore,
          scope: target.image.scope,
          nodeId: target.image.nodeId,
          request,
          signal: controller.signal,
        })
      : await generateImageOntoPage({
          service: getImageService(),
          store: useProjectStore,
          request,
          placement: placementFor(target),
          signal: controller.signal,
        });
    if (running.current !== controller) return; // cancelled, closed or replaced meanwhile
    running.current = null;
    if (outcome.status === 'added') {
      if ('nodeId' in outcome && typeof outcome.nodeId === 'string') {
        useProjectStore.getState().setSelectedNodes([outcome.nodeId]);
        revealPageObjects([outcome.nodeId]);
      }
      setPhase({ kind: 'done' });
    } else if (outcome.status === 'blocked') {
      setPhase({ kind: 'error', notice: aiImageErrorNotice(new Error(outcome.message), m) });
    } else if (outcome.status === 'failed') {
      setPhase({ kind: 'error', notice: aiImageErrorNotice(outcome.error, m) });
    } else {
      setPhase({ kind: 'idle' });
    }
  };

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
      active
        ? 'bg-indigo-600 border-indigo-600 text-white'
        : isDark
        ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
        : 'border-slate-200 text-slate-600 hover:bg-slate-100'
    }`;
  const button = 'px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div
      className="fixed inset-0 z-[1000100] flex items-center justify-center bg-slate-950/50 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="generate-image-title"
      data-testid="generate-image-dialog"
      data-phase={phase.kind}
      onKeyDown={(event) => {
        // Keys typed here are not canvas shortcuts.
        event.stopPropagation();
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <div
        className={`w-[min(480px,calc(100%-32px))] rounded-2xl p-6 shadow-2xl ${
          isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'
        }`}
      >
        <div className="flex items-center justify-between">
          <h2 id="generate-image-title" className="flex items-center gap-2 text-base font-semibold">
            <Sparkles className="w-4 h-4 text-indigo-500" />
            {m.aiImage.dialogTitle}
          </h2>
          <button
            type="button"
            onClick={close}
            title={m.aiImage.close}
            aria-label={m.aiImage.close}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
              isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            data-testid="generate-image-close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <label className={`mt-4 block text-xs font-semibold ${muted}`} htmlFor="generate-image-prompt">
          {m.aiImage.promptLabel}
        </label>
        <textarea
          id="generate-image-prompt"
          autoFocus
          rows={3}
          value={prompt}
          disabled={generating}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder={m.aiImage.promptPlaceholder}
          className={`mt-1 w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none select-text focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-60 ${
            isDark ? 'bg-slate-950 border-slate-700 placeholder:text-slate-600' : 'bg-slate-50 border-slate-200 placeholder:text-slate-400'
          }`}
          data-testid="generate-image-prompt"
        />

        <div className={`mt-4 text-xs font-semibold ${muted}`} id="generate-image-ratio-label">
          {m.aiImage.aspectRatioLabel}
        </div>
        <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-labelledby="generate-image-ratio-label">
          {IMAGE_ASPECT_RATIOS.map((ratio) => (
            <button
              key={ratio}
              type="button"
              role="radio"
              aria-checked={aspectRatio === ratio}
              disabled={generating}
              onClick={() => setAspectRatio(ratio)}
              className={`${chip(aspectRatio === ratio)} flex items-center gap-2`}
              data-testid={`generate-image-ratio-${ratio.replace(':', 'x')}`}
            >
              <span className="inline-block rounded-[3px] border-[1.5px] border-current" style={RATIO_PREVIEW[ratio]} />
              {ratio}
            </button>
          ))}
        </div>

        <div className={`mt-4 text-xs font-semibold ${muted}`} id="generate-image-style-label">
          {m.aiImage.styleLabel}
        </div>
        <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-labelledby="generate-image-style-label">
          {IMAGE_STYLES.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={style === option}
              disabled={generating}
              onClick={() => setStyle(option)}
              className={chip(style === option)}
              data-testid={`generate-image-style-${option}`}
            >
              {m.aiImage.styles[option]}
            </button>
          ))}
        </div>

        <label className="mt-4 flex items-center gap-2 text-sm cursor-pointer" title={m.aiImage.transparentHint}>
          <input
            type="checkbox"
            checked={transparent}
            disabled={generating}
            onChange={(event) => setTransparent(event.target.checked)}
            className="w-4 h-4 accent-indigo-600"
            data-testid="generate-image-transparent"
          />
          {m.aiImage.transparentLabel}
        </label>

        <div className="mt-5 min-h-[20px] text-sm" aria-live="polite">
          {phase.kind === 'generating' && (
            <p className={`flex items-center gap-2 ${muted}`} data-testid="generate-image-progress">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              {m.aiImage.generating}
            </p>
          )}
          {phase.kind === 'done' && (
            <p className="flex items-center gap-2 text-emerald-600 font-medium" data-testid="generate-image-done">
              <CircleCheck className="w-4 h-4" />
              {m.aiImage.done}
            </p>
          )}
          {phase.kind === 'error' && (
            <div className="text-rose-600" role="alert" data-testid="generate-image-error">
              <p>{phase.notice.text}</p>
              {phase.notice.setup && (
                <div className={`mt-2 text-xs ${muted}`}>
                  <p className="font-semibold">{phase.notice.setup.title}</p>
                  <ol className="mt-1 list-decimal pl-4 space-y-0.5">
                    {phase.notice.setup.steps.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-center justify-end gap-2">
          {generating ? (
            <button
              type="button"
              onClick={cancel}
              className={`${button} ${isDark ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-100 hover:bg-slate-200'}`}
              data-testid="generate-image-cancel"
            >
              {m.aiImage.cancel}
            </button>
          ) : (
            <>
              {phase.kind === 'done' && (
                <button
                  type="button"
                  onClick={close}
                  className={`${button} ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
                  data-testid="generate-image-finish"
                >
                  {m.aiImage.close}
                </button>
              )}
              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => void submit()}
                title={m.aiImage.submitHint}
                className={`${button} bg-indigo-600 hover:bg-indigo-500 text-white`}
                data-testid="generate-image-submit"
              >
                {phase.kind === 'done' ? m.aiImage.generateAnother : m.aiImage.submit}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

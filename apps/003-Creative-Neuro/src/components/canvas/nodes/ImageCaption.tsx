/**
 * Creative-Neuro Canvas Subsystem - Image Caption (shared by the Page and every Diagram scope)
 * Path: src/components/canvas/nodes/ImageCaption.tsx
 *
 * Width-matched caption above / below an Image with inline double-click editing. The Page
 * `ImageNode` and an Image inside a Diagram render the very same component, so position, align,
 * overflow modes, inline edit semantics and test ids are identical in both scopes (PRD #56, #89).
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { NeuroNodeData } from '../../../types/index.ts';
import { resolveImageCaptionConfig } from './nodeStyleUtils.ts';
import { useMessages } from '../../../i18n/index.ts';

/** The caption to store after an inline edit, or `null` when nothing changed. */
export function resolveCaptionCommit(draft: string, current: string): string | null {
  const next = draft.trim();
  return next !== current ? next : null;
}

export interface ImageCaptionProps {
  id: string;
  width: number;
  data: Partial<NeuroNodeData> | undefined;
  isDark: boolean;
  isNodeSelected: boolean;
  /** Persists the new caption (Page: `updateNodeData`; Diagram: its own document). */
  onCommit: (caption: string) => void;
  /** False in a Reading-mode Diagram: the caption is shown but cannot be edited. */
  editable?: boolean;
}

export const ImageCaption: React.FC<ImageCaptionProps> = ({
  id,
  width: W,
  data,
  isDark,
  isNodeSelected,
  onCommit,
  editable = true,
}) => {
  const m = useMessages();
  const captionConfig = resolveImageCaptionConfig(data);
  const [isEditingCaption, setIsEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(captionConfig.caption);
  const captionCancelledRef = useRef(false);
  const captionInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditingCaption) {
      setCaptionDraft(captionConfig.caption);
    }
  }, [captionConfig.caption, isEditingCaption]);

  useEffect(() => {
    if (isEditingCaption) {
      captionInputRef.current?.focus();
      captionInputRef.current?.select();
    }
  }, [isEditingCaption]);

  const startCaptionEdit = useCallback(
    (e: React.MouseEvent) => {
      if (!editable) return;
      e.stopPropagation();
      captionCancelledRef.current = false;
      setCaptionDraft(captionConfig.caption);
      setIsEditingCaption(true);
    },
    [captionConfig.caption, editable]
  );

  const commitCaptionEdit = useCallback(() => {
    if (captionCancelledRef.current) {
      captionCancelledRef.current = false;
      setIsEditingCaption(false);
      return;
    }
    const next = resolveCaptionCommit(captionDraft, captionConfig.caption);
    setIsEditingCaption(false);
    if (next !== null) onCommit(next);
  }, [captionDraft, captionConfig.caption, onCommit]);

  const cancelCaptionEdit = useCallback(() => {
    captionCancelledRef.current = true;
    setCaptionDraft(captionConfig.caption);
    setIsEditingCaption(false);
  }, [captionConfig.caption]);

  return (
    <div
      data-testid={`image-caption-${id}`}
      data-caption-position={captionConfig.captionPosition}
      data-caption-overflow={captionConfig.captionOverflow}
      onDoubleClick={startCaptionEdit}
      onClick={(e) => {
        if (isEditingCaption) e.stopPropagation();
      }}
      style={{
        width: W,
        textAlign: captionConfig.textAlign,
        fontSize: captionConfig.fontSize,
        color: captionConfig.color || (isDark ? '#e2e8f0' : '#334155'),
      }}
      className={`absolute left-0 px-1 py-0.5 rounded transition-opacity select-none cursor-text z-20 ${
        captionConfig.captionPosition === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
      } ${
        captionConfig.captionOverflow === 'truncate'
          ? 'overflow-hidden text-ellipsis whitespace-nowrap'
          : captionConfig.captionOverflow === 'visible'
          ? 'overflow-visible whitespace-nowrap'
          : 'whitespace-pre-wrap break-words'
      } ${
        isEditingCaption || captionConfig.caption
          ? 'opacity-100'
          : isNodeSelected
          ? 'opacity-70'
          : 'opacity-0 group-hover:opacity-70'
      }`}
    >
      {isEditingCaption ? (
        <input
          ref={captionInputRef}
          type="text"
          data-testid={`image-caption-input-${id}`}
          className={`nodrag nopan w-full px-1.5 py-0.5 rounded border outline-none ${
            isDark
              ? 'bg-slate-900 border-cyan-500 text-slate-100'
              : 'bg-white border-cyan-500 text-slate-900'
          }`}
          style={{
            textAlign: captionConfig.textAlign,
            fontSize: captionConfig.fontSize,
            color: captionConfig.color || (isDark ? '#f8fafc' : '#0f172a'),
          }}
          value={captionDraft}
          placeholder={m.canvas.captionPlaceholder}
          onChange={(e) => setCaptionDraft(e.target.value)}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onBlur={commitCaptionEdit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commitCaptionEdit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelCaptionEdit();
            }
          }}
        />
      ) : captionConfig.caption ? (
        <span>{captionConfig.caption}</span>
      ) : editable ? (
        <span className="italic opacity-60 text-[11px]">Double-click to add caption</span>
      ) : null}
    </div>
  );
};

export default ImageCaption;

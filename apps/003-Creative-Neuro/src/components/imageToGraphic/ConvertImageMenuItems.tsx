/**
 * The "Image to graphic" entry of an Image's context menu (#305, spec #253): a button that opens a small submenu with
 * one item per target. #307 adds MindMap and Auto by adding to `CONVERT_TARGETS`; nothing else here changes.
 * Path: src/components/imageToGraphic/ConvertImageMenuItems.tsx
 */
import React, { useState } from 'react';
import { ChevronRight, Shapes } from 'lucide-react';
import type { RecognitionTarget } from '../../ai/recognition/types.ts';
import { useMessages } from '../../i18n/index.ts';
import type { Messages } from '../../i18n/en.ts';
import { requestConvertImage } from './convertImageAction.ts';

/** The targets the submenu offers, with the test id suffix and label of each. */
export const CONVERT_TARGETS: ReadonlyArray<{ target: RecognitionTarget; testId: string; label: (m: Messages) => string }> = [
  { target: 'diagram', testId: 'context-convert-image-diagram', label: (m) => m.aiImageConvert.diagram },
];

export const ConvertImageMenuItems: React.FC<{ imageId: string; disabled: boolean; isDark: boolean; onClose: () => void }> = ({ imageId, disabled, isDark, onClose }) => {
  const m = useMessages();
  const [open, setOpen] = useState(false);
  const row = `w-full flex items-center gap-2 px-3 py-1.5 text-left cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-40 ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`;
  return (
    <>
      <button type="button" disabled={disabled} title={m.aiImageConvert.menuTitle} onClick={() => setOpen((v) => !v)} data-testid="context-convert-image" className={row}>
        <Shapes className="w-3.5 h-3.5 text-indigo-400" />
        <span className="flex-1">{m.aiImageConvert.menu}</span>
        <ChevronRight className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open &&
        !disabled &&
        CONVERT_TARGETS.map(({ target, testId, label }) => (
          <button
            key={target}
            type="button"
            onClick={() => {
              requestConvertImage(imageId, target);
              onClose();
            }}
            data-testid={testId}
            className={`${row} pl-9`}
          >
            <span>{label(m)}</span>
          </button>
        ))}
    </>
  );
};

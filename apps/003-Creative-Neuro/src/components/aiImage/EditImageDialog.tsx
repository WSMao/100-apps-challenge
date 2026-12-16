/**
 * The "edit with AI" dialog (spec #252, #289): what to change in the selected Image. "Edit" starts the job and
 * closes the dialog; progress, cancel, the done mark and errors live on the Image's overlay (#288), and the
 * result is its pending new image. Mounted once in App; opened with `openEditImageDialog`.
 * Path: src/components/aiImage/EditImageDialog.tsx
 */
import React, { useEffect, useState } from 'react';
import { Wand2, X } from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import { useMessages } from '../../i18n/index.ts';
import { closeEditImageDialog, useEditImageTarget } from './editImageDialogState.ts';
import { requestEditImage } from './editImageAction.ts';

export const EditImageDialog: React.FC = () => {
  const target = useEditImageTarget();
  const m = useMessages();
  const isDark = useProjectStore((s) => s.themeMode === 'dark');
  const [instruction, setInstruction] = useState('');

  useEffect(() => {
    if (target) setInstruction('');
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeEditImageDialog();
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [target]);

  if (!target) return null;

  const canSubmit = instruction.trim().length > 0;
  const submit = async () => {
    if (!canSubmit) return;
    const { scope, nodeId } = target;
    closeEditImageDialog();
    await requestEditImage(scope, nodeId, instruction);
  };

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const button = 'px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div
      className="fixed inset-0 z-[1000100] flex items-center justify-center bg-slate-950/50 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-image-title"
      data-testid="edit-image-dialog"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
    >
      <div className={`w-[min(440px,calc(100%-32px))] rounded-2xl p-6 shadow-2xl ${isDark ? 'bg-slate-900 text-slate-100' : 'bg-white text-slate-900'}`}>
        <div className="flex items-center justify-between">
          <h2 id="edit-image-title" className="flex items-center gap-2 text-base font-semibold">
            <Wand2 className="w-4 h-4 text-indigo-500" />
            {m.aiImageEdit.dialogTitle}
          </h2>
          <button
            type="button"
            onClick={closeEditImageDialog}
            title={m.aiImageEdit.cancel}
            aria-label={m.aiImageEdit.cancel}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="edit-image-close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <label className={`mt-4 block text-xs font-semibold ${muted}`} htmlFor="edit-image-instruction">
          {m.aiImageEdit.instructionLabel}
        </label>
        <textarea
          id="edit-image-instruction"
          autoFocus
          rows={3}
          value={instruction}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder={m.aiImageEdit.instructionPlaceholder}
          className={`mt-1 w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none select-text focus:ring-2 focus:ring-indigo-500/40 ${
            isDark ? 'bg-slate-950 border-slate-700 placeholder:text-slate-600' : 'bg-slate-50 border-slate-200 placeholder:text-slate-400'
          }`}
          data-testid="edit-image-instruction"
        />
        <p className={`mt-2 text-xs ${muted}`}>{m.aiImageEdit.hint}</p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={closeEditImageDialog}
            className={`${button} ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}
            data-testid="edit-image-cancel"
          >
            {m.aiImageEdit.cancel}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void submit()}
            className={`${button} bg-indigo-600 hover:bg-indigo-500 text-white`}
            data-testid="edit-image-submit"
          >
            {m.aiImageEdit.submit}
          </button>
        </div>
      </div>
    </div>
  );
};

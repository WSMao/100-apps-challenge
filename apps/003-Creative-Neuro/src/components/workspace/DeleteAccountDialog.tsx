/**
 * Delete account (#326): explains what is deleted, says it cannot be undone and that this device's local
 * projects stay, and only enables the button after the confirmation word is typed.
 */
import React, { useState } from 'react';
import { useMessages } from '../../i18n/index.ts';
import { deleteAccountInApp } from '../../account/appDeleteAccount.ts';
import { DeleteAccountError } from '../../account/deleteAccount.ts';

export const DeleteAccountDialog: React.FC<{ isDark: boolean; onClose: () => void }> = ({ isDark, onClose }) => {
  const m = useMessages();
  const [typed, setTyped] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = m.auth.deleteAccountWord;

  const run = async () => {
    setWorking(true);
    setError(null);
    try {
      await deleteAccountInApp(); // signs out on success: the sign-in screen replaces the app
      onClose();
    } catch (e) {
      setError(e instanceof DeleteAccountError && e.code === 'not-configured' ? m.auth.deleteAccountNotConfigured : m.auth.deleteAccountFailed);
      setWorking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={working ? undefined : onClose}>
      <div
        role="alertdialog"
        aria-labelledby="delete-account-title"
        data-testid="delete-account-dialog"
        className={`w-full max-w-md rounded-2xl shadow-2xl border p-6 space-y-4 text-sm ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="delete-account-title" className="text-base font-semibold text-red-500">
          {m.auth.deleteAccountTitle}
        </h3>
        <p data-testid="delete-account-explain">{m.auth.deleteAccountExplain}</p>
        <p className="text-slate-400" data-testid="delete-account-local-kept">
          {m.auth.deleteAccountLocalKept}
        </p>
        <label className="block space-y-1">
          <span>{m.auth.deleteAccountTypePrompt(word)}</span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={working}
            autoComplete="off"
            data-testid="delete-account-input"
            className={`w-full px-3 py-2 rounded-xl border ${isDark ? 'bg-slate-950 border-slate-700' : 'bg-white border-slate-300'}`}
          />
        </label>
        {error && (
          <p role="alert" className="text-red-500" data-testid="delete-account-error">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={working} data-testid="delete-account-cancel" className={`px-3 py-2 rounded-xl border cursor-pointer ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'}`}>
            {m.auth.deleteAccountCancel}
          </button>
          <button
            type="button"
            onClick={() => void run()}
            disabled={working || typed.trim() !== word}
            data-testid="delete-account-confirm"
            className="px-3 py-2 rounded-xl bg-red-600 text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {working ? m.auth.deleteAccountWorking : m.auth.deleteAccountConfirm}
          </button>
        </div>
      </div>
    </div>
  );
};

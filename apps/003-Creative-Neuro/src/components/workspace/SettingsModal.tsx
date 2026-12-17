import React from 'react';
import {
  X,
  Sliders,
  Sun,
  Moon,
  Info,
} from 'lucide-react';
import { useProjectStore } from '../../store/projectStore.ts';
import { DeleteAccountDialog } from './DeleteAccountDialog.tsx';
import { AuthorizedAppsSection } from './AuthorizedAppsSection.tsx';
import { HomeFolderSetting } from './HomeFolderControls.tsx';
import { languagePreference, setLanguagePreference, useMessages, type LanguagePreference } from '../../i18n/index.ts';
import { useAuth } from '../../auth/index.ts';
import { signOutInApp } from '../../account/appSignOut.ts';
import { useObservable } from '../../utils/observableValue.ts';
import type { ThemeMode } from '../../types/index.ts';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = React.useState<'general' | 'about'>('general');

  const themeMode = useProjectStore((s) => s.themeMode);
  const setThemeMode = useProjectStore((s) => s.setThemeMode);
  const m = useMessages();
  const language = useObservable(languagePreference);
  const auth = useAuth();
  const [deletingAccount, setDeletingAccount] = React.useState(false);

  if (!isOpen) return null;

  const isDark = themeMode === 'dark';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm select-none"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-2xl rounded-2xl shadow-2xl border overflow-hidden flex flex-col max-h-[85vh] transition-all ${
          isDark
            ? 'bg-slate-900 border-slate-800 text-slate-100'
            : 'bg-white border-slate-200 text-slate-800'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-6 py-4 border-b flex items-center justify-between ${
            isDark ? 'border-slate-800 bg-slate-950/40' : 'border-slate-100 bg-slate-50/50'
          }`}
        >
          <div className="flex items-center gap-2">
            <Sliders className="w-5 h-5 text-indigo-500" />
            <h2 className="font-semibold text-base tracking-tight">{m.settings.title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={m.settings.close}
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          className={`flex items-center border-b px-6 gap-6 text-sm font-medium ${
            isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-500'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`py-3 border-b-2 cursor-pointer transition ${
              activeTab === 'general'
                ? 'border-indigo-500 text-indigo-500 font-semibold'
                : 'border-transparent hover:text-slate-200'
            }`}
          >
            {m.settings.tabGeneral}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('about')}
            className={`py-3 border-b-2 cursor-pointer transition ${
              activeTab === 'about'
                ? 'border-indigo-500 text-indigo-500 font-semibold'
                : 'border-transparent hover:text-slate-200'
            }`}
          >
            {m.settings.tabAbout}
          </button>
        </div>

        {/* Content Area */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-sm">
          {activeTab === 'general' && (
            <div className="space-y-6">
              {/* Theme Settings */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  {m.settings.appearance}
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setThemeMode('light')}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border-2 text-left cursor-pointer transition ${
                      themeMode === 'light'
                        ? 'border-indigo-500 bg-indigo-500/10 font-semibold text-indigo-600'
                        : isDark
                        ? 'border-slate-800 hover:border-slate-700 bg-slate-800/40 text-slate-300'
                        : 'border-slate-200 hover:border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Sun className="w-5 h-5 text-amber-500" />
                    <div>
                      <div className="text-sm">{m.settings.lightTitle}</div>
                      <div className="text-xs text-slate-400 font-normal">{m.settings.lightHint}</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setThemeMode('dark')}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border-2 text-left cursor-pointer transition ${
                      themeMode === 'dark'
                        ? 'border-indigo-500 bg-indigo-500/10 font-semibold text-indigo-400'
                        : isDark
                        ? 'border-slate-800 hover:border-slate-700 bg-slate-800/40 text-slate-300'
                        : 'border-slate-200 hover:border-slate-300 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Moon className="w-5 h-5 text-indigo-400" />
                    <div>
                      <div className="text-sm">{m.settings.darkTitle}</div>
                      <div className="text-xs text-slate-400 font-normal">{m.settings.darkHint}</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Interface language (#189) */}
              <div>
                <label
                  htmlFor="settings-language"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3"
                >
                  {m.settings.language}
                </label>
                <select
                  id="settings-language"
                  value={language}
                  onChange={(event) => setLanguagePreference(event.target.value as LanguagePreference)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-sm cursor-pointer ${
                    isDark ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-800'
                  }`}
                  data-testid="settings-language"
                >
                  <option value="system">{m.settings.languageSystem}</option>
                  <option value="en">English</option>
                  <option value="zh-TW">繁體中文</option>
                </select>
              </div>

              <HomeFolderSetting isDark={isDark} />

              {/* Account (#317) */}
              {auth.status === 'signedIn' && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                    {m.auth.account}
                  </label>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm truncate" data-testid="settings-account-email">
                      {auth.user.email}
                    </span>
                    <button
                      type="button"
                      onClick={() => void signOutInApp()}
                      className={`px-3 py-2 rounded-xl border text-sm cursor-pointer ${
                        isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
                      }`}
                      data-testid="settings-sign-out"
                    >
                      {m.auth.signOut}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeletingAccount(true)}
                    className="mt-3 text-xs text-red-500 hover:underline cursor-pointer"
                    data-testid="settings-delete-account"
                  >
                    {m.auth.deleteAccount}
                  </button>
                </div>
              )}

              {/* External AI apps this account authorized (#333) */}
              {auth.status === 'signedIn' && <AuthorizedAppsSection isDark={isDark} />}
            </div>
          )}

          {activeTab === 'about' && (
            <div className="space-y-4 text-xs text-slate-400 leading-relaxed">
              <div className="flex items-center gap-2 text-sm text-slate-200 font-semibold">
                <Info className="w-4 h-4 text-cyan-400" />
                Creative-Neuro (003)
              </div>
              <p>{m.settings.aboutText}</p>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-300">
                React 19 • React Flow v12 • CodeMirror 6 • ELKjs • Dexie.js v4 • Pako
              </div>
            </div>
          )}
        </div>
      </div>
      {deletingAccount && <DeleteAccountDialog isDark={isDark} onClose={() => setDeletingAccount(false)} />}
    </div>
  );
};


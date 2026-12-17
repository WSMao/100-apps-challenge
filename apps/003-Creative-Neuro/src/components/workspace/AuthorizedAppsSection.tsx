/**
 * Settings: the external AI apps this account authorized, each with a Revoke button that asks first (#333).
 * Talks only to the consent service through its controller; nothing here knows about Supabase.
 */
import React, { useEffect, useMemo } from 'react';
import { createAuthorizedAppsController } from '../../auth/oauthConsent.ts';
import { getOAuthConsent } from '../../auth/oauthConsentApp.ts';
import { useMessages } from '../../i18n/index.ts';
import { useObservable } from '../../utils/observableValue.ts';

const when = (iso: string) => {
  const time = Date.parse(iso);
  return Number.isNaN(time) ? iso : new Date(time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

export const AuthorizedAppsSection: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  const m = useMessages().authorizedApps;
  const controller = useMemo(() => createAuthorizedAppsController({ service: getOAuthConsent() }), []);
  const state = useObservable(controller.state);
  useEffect(() => {
    void controller.load();
  }, [controller]);

  const border = isDark ? 'border-slate-700' : 'border-slate-300';
  return (
    <div data-testid="authorized-apps" data-state={state.status}>
      <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">{m.title}</label>
      <p className="text-xs text-slate-400 mb-3">{m.hint}</p>
      {state.status === 'loading' && <p className="text-xs text-slate-400">{m.loading}</p>}
      {state.status === 'error' && (
        <p role="alert" className="text-xs text-red-500" data-testid="authorized-apps-error">
          {m.loadFailed}: {state.message}
        </p>
      )}
      {state.status === 'ready' && state.grants.length === 0 && (
        <p className="text-xs text-slate-400" data-testid="authorized-apps-empty">
          {m.empty}
        </p>
      )}
      {state.status === 'ready' && state.grants.length > 0 && (
        <ul className="space-y-2">
          {state.grants.map((grant) => (
            <li key={grant.client.id} className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${border}`} data-testid="authorized-app" data-client-id={grant.client.id}>
              <div className="min-w-0">
                <div className="text-sm font-medium truncate" data-testid="authorized-app-name">
                  {grant.client.name || m.unnamed}
                </div>
                <div className="text-xs text-slate-400" data-testid="authorized-app-date">
                  {m.authorizedOn(when(grant.granted_at))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => controller.requestRevoke(grant.client.id)}
                disabled={state.busy}
                className={`px-3 py-1.5 rounded-xl border text-sm cursor-pointer ${isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'}`}
                data-testid="authorized-app-revoke"
              >
                {m.revoke}
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.status === 'ready' && state.error && (
        <p role="alert" className="mt-2 text-xs text-red-500" data-testid="authorized-apps-revoke-error">
          {m.revokeFailed}: {state.error}
        </p>
      )}
      {state.status === 'ready' && state.confirming && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60" onClick={state.busy ? undefined : controller.cancelRevoke}>
          <div
            role="alertdialog"
            aria-labelledby="revoke-app-title"
            data-testid="revoke-app-dialog"
            className={`w-full max-w-md rounded-2xl shadow-2xl border p-6 space-y-4 text-sm ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-800'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="revoke-app-title" className="text-base font-semibold text-red-500">
              {m.confirmTitle(state.confirming.client.name || m.unnamed)}
            </h3>
            <p>{m.confirmText}</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={controller.cancelRevoke} disabled={state.busy} className={`px-3 py-2 rounded-xl border cursor-pointer ${border}`} data-testid="revoke-app-cancel">
                {m.cancel}
              </button>
              <button type="button" onClick={() => void controller.confirmRevoke()} disabled={state.busy} className="px-3 py-2 rounded-xl bg-red-600 text-white cursor-pointer disabled:opacity-50" data-testid="revoke-app-confirm">
                {state.busy ? m.working : m.confirmRevoke}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

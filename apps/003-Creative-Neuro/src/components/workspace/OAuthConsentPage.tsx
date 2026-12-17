/**
 * The authorization consent page (#330): shown instead of the app when the address carries `?authorization_id=` (Supabase
 * Auth's OAuth server sends the user here to approve or deny an AI app). It sits inside `AuthGate`, so a signed-out user
 * signs in first and comes back to this same address.
 */
import { useEffect, useMemo } from 'react';
import { createConsentController, type ConsentState, type OAuthConsentService } from '../../auth/oauthConsent.ts';
import { useMessages } from '../../i18n/index.ts';
import { useObservable } from '../../utils/observableValue.ts';
import logoImg from '../../../assets/logo_circle.png';

interface Props {
  authorizationId: string;
  service: OAuthConsentService;
  navigate: (url: string) => void;
}

export function OAuthConsentPage({ authorizationId, service, navigate }: Props) {
  const m = useMessages().oauthConsent;
  const controller = useMemo(() => createConsentController({ authorizationId, service, navigate }), [authorizationId, service, navigate]);
  const state: ConsentState = useObservable(controller.state);
  useEffect(() => {
    void controller.load();
  }, [controller]);

  return (
    <div
      className="w-screen h-screen flex flex-col items-center justify-center gap-4 bg-slate-950 text-slate-100 font-sans p-6 overflow-auto select-text"
      data-testid="oauth-consent"
      data-state={state.status}
    >
      <img src={logoImg} alt="" className="w-16 h-16 rounded-full" />
      <h1 className="text-xl font-bold">{m.title}</h1>

      {state.status === 'loading' && (
        <p className="text-sm text-slate-400" role="status" data-testid="oauth-consent-loading">{m.loading}</p>
      )}

      {state.status === 'redirecting' && (
        <p className="text-sm text-slate-400" role="status" data-testid="oauth-consent-redirecting">{m.goingBack}</p>
      )}

      {state.status === 'error' && (
        <div className="max-w-md text-center space-y-2" role="alert" data-testid="oauth-consent-error">
          <p className="text-sm font-semibold text-rose-400">{m.failedTitle}</p>
          <p className="text-xs text-slate-400 break-words">{state.message}</p>
          <p className="text-xs text-slate-400">{m.failedHint}</p>
        </div>
      )}

      {state.status === 'ready' && (
        <div className="max-w-md w-full rounded-2xl border border-slate-700 bg-slate-900 p-5 space-y-3 text-sm">
          <p className="font-semibold" data-testid="oauth-consent-client">{m.askAccess(state.request.clientName || m.unnamedClient)}</p>
          <p className="text-slate-300">{m.willBeAbleTo}</p>
          <ul className="list-disc pl-5 text-slate-300 space-y-1">
            <li>{m.abilities}</li>
          </ul>
          <p className="text-xs text-slate-400">{m.onlyCloud}</p>
          {state.request.redirectUri && (
            <p className="text-xs text-slate-400 break-all">
              {m.returnTo} <span data-testid="oauth-consent-redirect">{state.request.redirectUri}</span>
            </p>
          )}
          <p className="text-xs text-slate-400">{m.revokeLater}</p>
          {state.error && (
            <p role="alert" className="text-xs text-rose-400" data-testid="oauth-consent-decision-error">
              {m.decisionFailed}: {state.error}
            </p>
          )}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              disabled={state.busy}
              onClick={() => void controller.deny()}
              className="flex-1 px-4 py-2 rounded-xl border border-slate-600 hover:bg-slate-800 text-sm font-semibold cursor-pointer disabled:opacity-50"
              data-testid="oauth-consent-deny"
            >
              {m.deny}
            </button>
            <button
              type="button"
              disabled={state.busy}
              onClick={() => void controller.approve()}
              className="flex-1 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
              data-testid="oauth-consent-allow"
            >
              {state.busy ? m.working : m.allow}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Everyone signs in before using Neuro (#317): signed out shows only the sign-in screen, and the
 * app (its storage, projects, AI) starts only once someone is signed in.
 */
import React, { useState } from 'react';
import { getAuth, useAuth } from '../../auth/index.ts';
import { useMessages } from '../../i18n/index.ts';
import logoImg from '../../../assets/logo_circle.png';

function SignInScreen({ hint }: { hint?: string }) {
  const m = useMessages();
  const [error, setError] = useState<string | null>(null);
  const signIn = () => {
    setError(null);
    // Come back to the link that was opened, including ?project=<id>.
    getAuth()
      .signIn(window.location.href)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  };
  return (
    <div
      className="w-screen h-screen flex flex-col items-center justify-center gap-5 bg-slate-950 text-slate-100 font-sans"
      data-testid="sign-in-screen"
    >
      <img src={logoImg} alt="" className="w-20 h-20 rounded-full" />
      <h1 className="text-xl font-bold">Creative-Neuro</h1>
      {hint && (
        <p className="text-sm text-slate-300 max-w-sm text-center" data-testid="sign-in-hint">
          {hint}
        </p>
      )}
      <button
        type="button"
        onClick={signIn}
        className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold cursor-pointer transition"
        data-testid="sign-in-google"
      >
        {m.auth.signInWithGoogle}
      </button>
      {error && (
        <p role="alert" className="text-xs text-rose-400 max-w-sm text-center" data-testid="sign-in-error">
          {m.auth.signInFailed}: {error}
        </p>
      )}
    </div>
  );
}

/** Shown while the saved sign-in is being restored (a real Supabase session is read asynchronously). */
function SigningInLoading() {
  const m = useMessages();
  return (
    <div
      className="w-screen h-screen flex flex-col items-center justify-center gap-4 bg-slate-950 text-slate-400 font-sans text-sm"
      data-testid="auth-loading"
      role="status"
    >
      <img src={logoImg} alt="" className="w-16 h-16 rounded-full animate-pulse" />
      <span>{m.auth.restoringSession}</span>
    </div>
  );
}

/** `signInHint`: why the user is asked to sign in (e.g. an AI app is waiting for their authorization). */
export function AuthGate({ children, signInHint }: { children: React.ReactNode; signInHint?: string }) {
  const state = useAuth();
  if (state.status === 'loading') return <SigningInLoading />;
  if (state.status === 'signedOut') return <SignInScreen hint={signInHint} />;
  return <>{children}</>;
}
